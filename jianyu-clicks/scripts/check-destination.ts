import { validateDestination } from "../src/lib/destination.ts";

const exact = "https://www.jianyu360.cn/article/test.html";
const exactResult = validateDestination(exact);
if (!exactResult.ok || exactResult.href !== exact) {
  console.error("exact href mismatch", exactResult);
  process.exit(1);
}

const cases: Array<[string | null, boolean]> = [
  ["https://www.jianyu360.cn/article/test.html", true],
  ["https://jianyu360.cn/", true],
  ["https://jianyu360.cn/path?a=1&b=2", true],
  ["  https://www.jianyu360.cn/x  ", true],
  ["https://WWW.JIANYU360.CN/x", true],
  ["https://evil.example.com", false],
  ["https://www.jianyu360.cn.evil.example.com", false],
  ["https://evil.example.com/www.jianyu360.cn", false],
  ["http://www.jianyu360.cn/article/test.html", false],
  ["javascript:alert(1)", false],
  ["data:text/html,hi", false],
  ["https://user:pass@www.jianyu360.cn/", false],
  ["https://www.jianyu360.cn@evil.example.com/", false],
  ["https://www.jianyu360.cn:8443/", false],
  ["//www.jianyu360.cn/", false],
  ["https://www.jianyu360.cn\\@evil.example.com", false],
  ["https://evil.example.com#@www.jianyu360.cn", false],
  ["https://notjianyu360.cn/", false],
  [null, false],
  ["", false],
];

let failed = 0;
for (const [input, expected] of cases) {
  const result = validateDestination(input);
  if (result.ok !== expected) {
    failed += 1;
    console.error("unexpected", JSON.stringify(input), result);
  }
}

const defaultPort = validateDestination("https://www.jianyu360.cn:443/article/test.html");
if (!defaultPort.ok || defaultPort.href !== exact) {
  failed += 1;
  console.error("default port was not normalized", defaultPort);
}

if (failed > 0) {
  console.error(`${failed} destination checks failed`);
  process.exit(1);
}

console.log(`destination checks passed (${cases.length + 2})`);
