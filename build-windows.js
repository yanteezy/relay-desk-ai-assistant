import { buildSync } from "esbuild";
import { writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";

if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Build with Windows x64 Node.js 26");
const files = [
  "LICENSE",
  "node_modules/lucide-static/LICENSE",
  "node_modules/@fontsource-variable/manrope/LICENSE",
  ...readdirSync("public").map((name) => "public/" + name),
  ...["latin", "cyrillic"].map(
    (lang) =>
      "node_modules/@fontsource-variable/manrope/files/manrope-" +
      lang +
      "-wght-normal.woff2",
  ),
  ..."headset search send arrow-left circle-check messages-square plug inbox book-open bot log-out check plus trash-2 eye panels-top-left braces terminal sliders-horizontal arrow-up-right copy"
    .split(" ")
    .map((icon) => "node_modules/lucide-static/icons/" + icon + ".svg"),
];
buildSync({
  entryPoints: ["server.js"],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: "relaydesk-bundle.cjs",
  external: [
    "pg-native",
    "kerberos",
    "@mongodb-js/zstd",
    "@aws-sdk/*",
    "gcp-metadata",
    "snappy",
    "mongodb-client-encryption",
    "socks",
  ],
  legalComments: "inline",
});
const config = "relaydesk-sea.json";
writeFileSync(
  config,
  JSON.stringify({
    main: "relaydesk-bundle.cjs",
    mainFormat: "commonjs",
    output: "RelayDesk-5.exe",
    disableExperimentalSEAWarning: true,
    assets: Object.fromEntries(files.map((f) => [f, f])),
  }),
  { flag: "wx" },
);
try {
  execFileSync(process.execPath, ["--build-sea=" + config], {
    stdio: "inherit",
  });
} finally {
  unlinkSync(config);
  unlinkSync("relaydesk-bundle.cjs");
}
