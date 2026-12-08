// The sandbox image of BuildSwipe previews (PROMPT_MVP §6.3): Node.js LTS
// versions, Python, PHP, PostgreSQL, Redis and Git. Services run inside the
// sandbox. Build it once with:   E2B_API_KEY=... node e2b/template.mjs
//
// NOT YET BUILT (no E2B account when this was written). It follows the
// `Template` builder of the `e2b` package, version 2.67.1.
import { defaultBuildLogger, Template } from "e2b";

const NAME = process.env.E2B_TEMPLATE ?? "buildswipe-preview";
/** The Node.js versions a repository may ask for; the first one is the default. */
const NODE_VERSIONS = ["22", "24", "20"];

const installNode = NODE_VERSIONS.map(
  (major) =>
    `mkdir -p /opt/node/${major} && curl -fsSL https://nodejs.org/dist/latest-v${major}.x/SHASUMS256.txt -o /tmp/sums-${major}.txt` +
    ` && file=$(grep -o 'node-v[0-9.]*-linux-x64.tar.xz' /tmp/sums-${major}.txt | head -n 1)` +
    ` && curl -fsSL "https://nodejs.org/dist/latest-v${major}.x/$file" -o "/tmp/$file"` +
    ` && (cd /tmp && grep " $file\\$" /tmp/sums-${major}.txt | sha256sum -c -)` +
    ` && tar -xJf "/tmp/$file" -C /opt/node/${major} --strip-components=1 && rm "/tmp/$file" /tmp/sums-${major}.txt`,
);

export const template = Template()
  .fromUbuntuImage("24.04")
  .setUser("root")
  .aptInstall(
    [
      "ca-certificates",
      "curl",
      "git",
      "xz-utils",
      "build-essential",
      // What closes the application's port to the outside (src/server/sandbox/e2b.ts).
      "iptables",
      "postgresql",
      "postgresql-contrib",
      "redis-server",
      "python3",
      "python3-pip",
      "python3-venv",
      "php-cli",
      "php-mbstring",
      "php-xml",
      "php-curl",
      "php-pgsql",
      "composer",
    ],
    { noInstallRecommends: true },
  )
  .runCmd(installNode, { user: "root" })
  // The default Node.js for everyone, and for the gate.
  .runCmd(`for tool in node npm npx corepack; do ln -sf /opt/node/${NODE_VERSIONS[0]}/bin/$tool /usr/local/bin/$tool; done`, { user: "root" })
  // The packaged services must not start on their own: each preview starts its own, on the loopback address.
  .runCmd("systemctl disable postgresql redis-server 2>/dev/null || true", { user: "root" })
  // The unprivileged account that runs the repository's commands.
  .runCmd("id app 2>/dev/null || useradd --create-home --shell /bin/bash app", { user: "root" })
  .runCmd("install -d -m 755 /bs", { user: "root" });

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.E2B_API_KEY) {
    console.error("Set E2B_API_KEY first (see docs/COMPTES.md).");
    process.exit(1);
  }
  const built = await Template.build(template, NAME, {
    cpuCount: 2,
    memoryMB: 4096,
    onBuildLogs: defaultBuildLogger(),
  });
  console.log(`Template "${built.name}" is ready (id ${built.templateId}).`);
}
