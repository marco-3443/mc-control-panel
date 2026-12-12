import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config();

const rootDir = process.cwd();

export const config = {
  port: Number(process.env.PORT || 3001),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET || 'mc-panel-super-secret-change-in-production',
  dataDir: path.resolve(rootDir, process.env.DATA_DIR || 'data'),
  serversDir: path.resolve(rootDir, process.env.SERVERS_DIR || 'servers'),
  backupsDir: path.resolve(rootDir, process.env.BACKUPS_DIR || 'backups'),
  binDir: path.resolve(rootDir, 'bin'),
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
  enableTunnel: process.env.ENABLE_TUNNEL !== 'false',
  cloudflaredPath: process.env.CLOUDFLARED_PATH || '',
  githubToken: process.env.GITHUB_TOKEN || '',
  githubRepo: process.env.GITHUB_REPO || 'marco-3443/mc-control-panel',
  githubBranch: process.env.GITHUB_BRANCH || 'main',
};

for (const dir of [config.dataDir, config.serversDir, config.backupsDir, config.binDir]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
