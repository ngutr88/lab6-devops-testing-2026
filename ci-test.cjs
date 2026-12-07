const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const sonar = process.env.SONAR_HOST_URL || 'http://127.0.0.1:9001';
const zap = process.env.ZAP_URL || 'http://127.0.0.1:8090';
const target = 'http://host.docker.internal:3000';
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function json(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return response.json();
}

async function waitFor(getValue, ready, label, timeout = 900000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await getValue();
    if (ready(value)) return value;
    await pause(3000);
  }
  throw new Error(`${label} timed out`);
}

async function zapApi(section, type, action, params = {}) {
  const result = JSON.parse(await zapText(`/JSON/${section}/${type}/${action}/?${new URLSearchParams(params)}`));
  if (result.code) throw new Error(JSON.stringify(result));
  return result;
}

function zapText(route) {
  return new Promise((resolve, reject) => {
    const request = require('node:http').get(zap + route, { headers: { Host: 'localhost:8080' } }, response => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { data += chunk; });
      response.on('end', () => response.statusCode === 200 ? resolve(data) : reject(new Error(`ZAP HTTP ${response.statusCode}`)));
    });
    request.setTimeout(30000, () => request.destroy(new Error('ZAP request timeout')));
    request.on('error', reject);
  });
}

async function main() {
  let server;
  const token = process.env.SONAR_TOKEN;
  if (!token) throw new Error('Set SONAR_TOKEN before running the pipeline.');
  const auth = { Authorization: `Basic ${Buffer.from(token + ':').toString('base64')}` };
  try {
    console.log('[1/4] SonarQube analysis');
    const scannerArgs = [`-Dsonar.host.url=${sonar}`, `-Dsonar.token=${token}`, `-Dsonar.login=${token}`];
    const scanner = process.env.SONAR_SCANNER_JAR
      ? spawnSync('java', ['-jar', process.env.SONAR_SCANNER_JAR, ...scannerArgs], { encoding: 'utf8', timeout: 900000 })
      : spawnSync(process.execPath, [path.join('node_modules', '@sonar', 'scan', 'bin', 'sonar-scanner.js'), ...scannerArgs], { encoding: 'utf8', timeout: 900000 });
    const scannerLog = `${scanner.stdout || ''}\n${scanner.stderr || ''}`.split(token).join('[REDACTED]');
    fs.writeFileSync('sonar-scanner.log', scannerLog);
    console.log(scannerLog);
    if (scanner.status !== 0) throw new Error('SonarScanner failed');
    const taskFile = fs.readFileSync('.scannerwork/report-task.txt', 'utf8');
    const taskUrl = taskFile.match(/^ceTaskUrl=(.+)$/m)[1].trim();
    const task = await waitFor(() => json(taskUrl, { headers: auth }), value => ['SUCCESS', 'FAILED', 'CANCELED'].includes(value.task.status), 'Sonar analysis');
    if (task.task.status !== 'SUCCESS') throw new Error('Sonar analysis did not succeed');
    for (const [file, endpoint] of [
      ['sonar-measures.json', '/api/measures/component?component=devops-lab6&metricKeys=bugs,vulnerabilities,code_smells,security_hotspots,duplicated_lines_density,ncloc,alert_status'],
      ['sonar-issues.json', '/api/issues/search?componentKeys=devops-lab6&ps=100'],
      ['sonar-hotspots.json', '/api/hotspots/search?projectKey=devops-lab6&ps=100']
    ]) fs.writeFileSync(file, JSON.stringify(await json(sonar + endpoint, { headers: auth }), null, 2));

    console.log('[2/4] Starting API');
    try {
      await fetch('http://127.0.0.1:3000/api/students', { signal: AbortSignal.timeout(2000) });
      throw new Error('Port 3000 already serves an API; stop it before running CI.');
    } catch (error) {
      if (error.message.startsWith('Port 3000')) throw error;
    }
    // This deliberately vulnerable sample must not inherit real environment secrets.
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PORT: '3000', NODE_ENV: 'lab' };
    server = spawn(process.execPath, ['server.js'], { env, stdio: 'inherit' });
    await waitFor(async () => { try { return await json('http://127.0.0.1:3000/api/students'); } catch { return null; } }, value => value?.success, 'API startup', 30000);
    if (server.exitCode !== null) throw new Error('API process failed to start');

    console.log('[3/4] Newman functional tests');
    const newman = require('newman');
    await new Promise((resolve, reject) => newman.run({ collection: require('./Student-API-Tests.json'), reporters: ['cli', 'json'], reporter: { json: { export: 'newman-report.json' } } }, (err, result) => err || result.run.failures.length ? reject(err || new Error('Newman assertions failed')) : resolve()));

    console.log('[4/4] ZAP active scan (local lab only)');
    await zapApi('core', 'view', 'version');
    await zapApi('core', 'action', 'newSession', { name: '', overwrite: 'true' });
    // JSON APIs have no navigable links: seed each endpoint explicitly.
    for (const endpoint of ['/api/students', '/api/students/SV001', '/api/students/SV999', '/api/search?q=missing', '/api/debug']) {
      await zapApi('core', 'action', 'accessUrl', { url: target + endpoint, followRedirects: 'false' });
    }
    const spider = await zapApi('spider', 'action', 'scan', { url: target + '/api/students', maxChildren: '10' });
    await waitFor(() => zapApi('spider', 'view', 'status', { scanId: spider.scan }), value => value.status === '100', 'Spider');
    const scan = await zapApi('ascan', 'action', 'scan', { url: target, recurse: 'true' });
    await waitFor(() => zapApi('ascan', 'view', 'status', { scanId: scan.scan }), value => value.status === '100', 'Active scan');
    await waitFor(() => zapApi('pscan', 'view', 'recordsToScan'), value => Number(value.recordsToScan) === 0, 'Passive scan');
    fs.writeFileSync('zap-report.html', await zapText('/OTHER/core/other/htmlreport/'));
    fs.writeFileSync('zap-alerts.json', JSON.stringify(await zapApi('core', 'view', 'alerts', { baseurl: target, count: '10000' }), null, 2));
    console.log('All 4 stages completed. Findings are retained for this deliberately vulnerable lab.');
  } finally {
    if (server) server.kill();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
