import { spawn, execSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { config } from './config.js';

const CLOUDFLARED_WIN_URL =
  'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

class TunnelManager {
  private child: ChildProcess | null = null;
  private activeUrl: string | null = null;
  private status: 'disabled' | 'starting' | 'connected' | 'error' = 'disabled';

  public getInfo() {
    return {
      status: this.status,
      url: this.activeUrl,
    };
  }

  private resolveBinary(): string | null {
    if (config.cloudflaredPath && fs.existsSync(config.cloudflaredPath)) {
      return config.cloudflaredPath;
    }

    const localBin = path.join(config.binDir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
    if (fs.existsSync(localBin)) {
      return localBin;
    }

    try {
      const cmd = process.platform === 'win32' ? 'where cloudflared' : 'which cloudflared';
      const found = execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .split(/\r?\n/)[0]
        ?.trim();
      if (found && fs.existsSync(found)) {
        return found;
      }
    } catch {
      // Not in PATH
    }

    return null;
  }

  private async downloadWindowsBinary(destPath: string): Promise<boolean> {
    try {
      console.log('[Tunnel] cloudflared not found. Downloading official Windows binary...');
      const res = await fetch(CLOUDFLARED_WIN_URL, { redirect: 'follow' });
      if (!res.ok) return false;
      const arrayBuf = await res.arrayBuffer();
      fs.writeFileSync(destPath, Buffer.from(arrayBuf));
      console.log(`[Tunnel] Downloaded cloudflared to ${destPath}`);
      return true;
    } catch (err) {
      console.error('[Tunnel] Failed to download cloudflared:', err);
      return false;
    }
  }

  private async notifyDiscord(tunnelUrl: string): Promise<void> {
    if (!config.discordWebhookUrl) return;
    try {
      await fetch(config.discordWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [
            {
              title: 'تم تشغيل نفق لوحة تحكم ماين كرافت',
              description: `رابط الاتصال النشط للخادم المحلي:\n**${tunnelUrl}**`,
              color: 0x10b981,
              timestamp: new Date().toISOString(),
            },
          ],
        }),
      });
    } catch (err) {
      console.error('[Tunnel] Discord webhook notification failed:', err);
    }
  }

  private async upsertGithubFile(
    repo: string,
    branch: string,
    filePath: string,
    jsonContent: string
  ): Promise<boolean> {
    const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
    const headers = {
      Authorization: `Bearer ${config.githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'mc-host-agent/1.0.0',
      'Content-Type': 'application/json',
    };

    try {
      let existingSha: string | undefined;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
      if (getRes.ok) {
        const existing = (await getRes.json()) as { sha?: string };
        existingSha = existing.sha;
      } else if (getRes.status !== 404) {
        return false;
      }

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: `chore: update active Cloudflare tunnel URL (${new Date().toISOString()})`,
          content: Buffer.from(jsonContent, 'utf-8').toString('base64'),
          branch,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
      });

      return putRes.ok;
    } catch {
      return false;
    }
  }

  private async syncTunnelConfig(tunnelUrl: string): Promise<void> {
    const payload = JSON.stringify(
      {
        backendUrl: tunnelUrl,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    );

    // 1. Update local frontend/public/tunnel-config.json if present
    const localConfigPath = path.resolve(process.cwd(), '../frontend/public/tunnel-config.json');
    try {
      if (fs.existsSync(path.dirname(localConfigPath))) {
        fs.writeFileSync(localConfigPath, payload + '\n', 'utf-8');
      }
    } catch {
      // Ignore local file write errors
    }

    // 2. Push to GitHub Pages repository via GitHub REST API
    if (!config.githubToken || !config.githubRepo) {
      console.warn('[Tunnel] GITHUB_TOKEN not set in backend/.env; skipping GitHub Pages auto-sync.');
      return;
    }

    const syncedMain = await this.upsertGithubFile(
      config.githubRepo,
      config.githubBranch,
      'frontend/public/tunnel-config.json',
      payload + '\n'
    );
    if (syncedMain) {
      console.log(`[Tunnel] Synced tunnel-config.json to ${config.githubRepo} (${config.githubBranch}).`);
    } else {
      console.warn(`[Tunnel] Failed to sync tunnel-config.json to ${config.githubRepo} (${config.githubBranch}).`);
    }

    // Also update gh-pages branch directly if the repo uses a gh-pages branch
    const branchCheck = await fetch(
      `https://api.github.com/repos/${config.githubRepo}/branches/gh-pages`,
      {
        headers: {
          Authorization: `Bearer ${config.githubToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'mc-host-agent/1.0.0',
        },
      }
    ).catch(() => null);

    if (branchCheck && branchCheck.ok) {
      await this.upsertGithubFile(config.githubRepo, 'gh-pages', 'tunnel-config.json', payload + '\n');
    }
  }

  public async start(port: number): Promise<void> {
    if (!config.enableTunnel) {
      this.status = 'disabled';
      return;
    }

    this.status = 'starting';
    let bin = this.resolveBinary();
    if (!bin && process.platform === 'win32') {
      const localBin = path.join(config.binDir, 'cloudflared.exe');
      const ok = await this.downloadWindowsBinary(localBin);
      if (ok) bin = localBin;
    }

    if (!bin) {
      this.status = 'error';
      console.warn('[Tunnel] cloudflared binary unavailable. Running in local-only mode.');
      return;
    }

    this.child = spawn(bin, ['tunnel', '--url', `http://localhost:${port}`, '--no-autoupdate'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const handleLine = (line: string) => {
      const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && !this.activeUrl) {
        this.activeUrl = match[0];
        this.status = 'connected';
        console.log('\n==============================================================');
        console.log('  CLOUDFLARE QUICK TUNNEL ACTIVE (HTTPS / WSS)');
        console.log(`  URL: ${this.activeUrl}`);
        console.log('==============================================================\n');
        void this.syncTunnelConfig(this.activeUrl);
        void this.notifyDiscord(this.activeUrl);
      }
    };

    if (this.child.stdout) {
      readline.createInterface({ input: this.child.stdout }).on('line', handleLine);
    }
    if (this.child.stderr) {
      readline.createInterface({ input: this.child.stderr }).on('line', handleLine);
    }

    this.child.on('exit', () => {
      if (this.status !== 'disabled') {
        this.status = 'error';
      }
    });
  }

  public stop(): void {
    this.status = 'disabled';
    if (this.child && !this.child.killed) {
      this.child.kill();
    }
  }
}

export const tunnelManager = new TunnelManager();
