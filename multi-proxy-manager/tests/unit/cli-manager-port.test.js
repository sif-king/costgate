// bin/costgate 的 manager 端口必须接 MANAGER_URL 约定，不硬写 18792。
// 黑盒验证：起假 manager server → 设 MANAGER_URL 指向它 → spawn CLI →
// 断输出含假 server 的独特特征值。若 managerPort() 被改回硬编码，
// CLI 会连真 18792（或无服务），特征值不出现，测试红——真红守卫。

'use strict';

const http = require('http');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const CLI = path.join(__dirname, '..', '..', '..', 'bin', 'costgate');

// 独特特征值：真 18792 上的服务几乎不可能返回同样的串，保证真红。
const PROBE_LABEL = 'E2E_MANAGER_PORT_PROBE_XYZ';
const PROBE_TOTAL = 987654;
// CLI 用 nf() 输出，987654 → "987,654"（千分位）。
const PROBE_TOTAL_FMT = '987,654';

function startFakeManager() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/api/gates') {
        res.end(JSON.stringify({
          summary: { total: PROBE_TOTAL, on: 1, off: 0, unknown: 0 },
          gates: [{ id: 'probe', label: PROBE_LABEL, on: true }],
        }));
      } else if (req.url === '/api/status') {
        res.end(JSON.stringify({
          probe: { rawHealth: { circuit: { enabled: true, mode: 'block', totals: { tracked: PROBE_TOTAL, outcomes: 1 } } } },
        }));
      } else {
        res.end('{}');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function runCli(cmd, env) {
  const { stdout } = await execFileAsync(process.execPath, [CLI, cmd], { env });
  return stdout;
}

test('gates/circuit 的 manager 端口跟随 MANAGER_URL（不硬写 18792）', async () => {
  const server = await startFakeManager();
  const port = server.address().port;
  const env = { ...process.env, MANAGER_URL: `http://127.0.0.1:${port}` };
  try {
    const gatesOut = await runCli('gates', env);
    expect(gatesOut).toContain(PROBE_LABEL);
    expect(gatesOut).toContain(PROBE_TOTAL_FMT);

    const circuitOut = await runCli('circuit', env);
    expect(circuitOut).toContain('probe');
    expect(circuitOut).toContain(PROBE_TOTAL_FMT);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}, 15000);
