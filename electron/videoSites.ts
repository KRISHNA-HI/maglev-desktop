import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { app } from 'electron';

const execFileAsync = promisify(execFile);

export interface VideoSiteStatus {
  ytDlpPath: string | null;
  ytDlpVersion: string | null;
  ffmpegPath: string | null;
  builtIn: boolean;
}

export class VideoSitesManager {
  readonly binDir: string;

  constructor(userDataDir: string) {
    this.binDir = path.join(userDataDir, 'bin');
  }

  private ytDlpAssetName(): string {
    return process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
  }

  private ffmpegNames(): string[] {
    return process.platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg'];
  }

  private findInPaths(names: string[]): { filePath: string | null; builtIn: boolean } {
    const appRoot = app.getAppPath();
    for (const name of names) {
      const localBin = path.join(this.binDir, name);
      if (fs.existsSync(localBin)) return { filePath: localBin, builtIn: false };
      const bundled = path.join(appRoot, 'resources', 'bin', name);
      if (fs.existsSync(bundled)) return { filePath: bundled, builtIn: true };
      const packaged = path.join(process.resourcesPath ?? appRoot, 'bin', name);
      if (fs.existsSync(packaged)) return { filePath: packaged, builtIn: true };
    }
    const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of pathDirs) {
      for (const name of names) {
        const candidate = path.join(dir, name);
        if (fs.existsSync(candidate)) return { filePath: candidate, builtIn: false };
      }
    }
    return { filePath: null, builtIn: false };
  }

  resolveYtDlp(): { filePath: string | null; builtIn: boolean } {
    const names = process.platform === 'win32' ? ['yt-dlp.exe', 'yt-dlp'] : ['yt-dlp_macos', 'yt-dlp'];
    return this.findInPaths(names);
  }

  resolveFfmpeg(): string | null {
    return this.findInPaths(this.ffmpegNames()).filePath;
  }

  async getStatus(): Promise<VideoSiteStatus> {
    const { filePath, builtIn } = this.resolveYtDlp();
    const ffmpegPath = this.resolveFfmpeg();
    let ytDlpVersion: string | null = null;
    if (filePath) {
      try {
        const { stdout } = await execFileAsync(filePath, ['--version'], { timeout: 8000 });
        ytDlpVersion = stdout.trim() || null;
      } catch {
        ytDlpVersion = null;
      }
    }
    return { ytDlpPath: filePath, ytDlpVersion, ffmpegPath, builtIn };
  }

  /**
   * Downloads the official yt-dlp release binary and verifies its SHA-256 against `SHA2-256SUMS`.
   */
  async installOrUpdateYtDlp(): Promise<{ ok: boolean; version?: string; error?: string }> {
    const assetName = this.ytDlpAssetName();
    try {
      const releaseRes = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {
        headers: { 'User-Agent': 'Maglev-Desktop' },
      });
      if (!releaseRes.ok) {
        return { ok: false, error: `GitHub returned HTTP ${releaseRes.status}` };
      }
      const release = (await releaseRes.json()) as {
        tag_name: string;
        assets: Array<{ name: string; browser_download_url: string }>;
      };
      const binAsset = release.assets.find((a) => a.name === assetName);
      const sumsAsset = release.assets.find((a) => a.name === 'SHA2-256SUMS');
      if (!binAsset || !sumsAsset) {
        return { ok: false, error: `Could not find ${assetName} or SHA2-256SUMS in latest release` };
      }

      const sumsRes = await fetch(sumsAsset.browser_download_url);
      if (!sumsRes.ok) return { ok: false, error: 'Failed to fetch SHA2-256SUMS' };
      const sumsText = await sumsRes.text();
      const expectedLine = sumsText.split(/\r?\n/).find((l) => l.trim().endsWith(` ${assetName}`));
      const expectedSha = expectedLine?.trim().split(/\s+/)[0]?.toLowerCase();
      if (!expectedSha || expectedSha.length !== 64) {
        return { ok: false, error: 'SHA-256 checksum entry missing for platform binary' };
      }

      const binRes = await fetch(binAsset.browser_download_url);
      if (!binRes.ok) return { ok: false, error: `Failed to download ${assetName}` };
      const buf = Buffer.from(await binRes.arrayBuffer());
      const actualSha = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
      if (actualSha !== expectedSha) {
        return { ok: false, error: 'Downloaded yt-dlp binary failed SHA-256 verification' };
      }

      fs.mkdirSync(this.binDir, { recursive: true });
      const targetPath = path.join(this.binDir, assetName);
      const tmpPath = `${targetPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      if (process.platform !== 'win32') fs.chmodSync(tmpPath, 0o755);
      fs.renameSync(tmpPath, targetPath);

      const { stdout } = await execFileAsync(targetPath, ['--version'], { timeout: 10000 });
      return { ok: true, version: stdout.trim() || release.tag_name };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Downloads a static ffmpeg binary into `userData/bin/` for Windows or macOS.
   */
  async installFfmpeg(): Promise<{ ok: boolean; error?: string }> {
    const tmpDir = path.join(this.binDir, `ffmpeg-tmp-${Date.now()}`);
    const zipPath = path.join(tmpDir, 'ffmpeg.zip');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      const url =
        process.platform === 'win32'
          ? 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
          : process.platform === 'darwin'
            ? 'https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip'
            : null;
      if (!url) {
        return { ok: false, error: 'Automatic ffmpeg install is only supported on Windows and macOS.' };
      }

      const res = await fetch(url, { headers: { 'User-Agent': 'Maglev-Desktop' } });
      if (!res.ok) return { ok: false, error: `Download failed (HTTP ${res.status})` };
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(zipPath, buf);

      const extractDir = path.join(tmpDir, 'out');
      fs.mkdirSync(extractDir, { recursive: true });
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
          ],
          { timeout: 120_000 },
        );
      } else {
        await execFileAsync('unzip', ['-o', zipPath, '-d', extractDir], { timeout: 120_000 });
      }

      const targetName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
      const findBinary = (dir: string): string | null => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            const hit = findBinary(full);
            if (hit) return hit;
          } else if (entry.name.toLowerCase() === targetName) {
            return full;
          }
        }
        return null;
      };

      const found = findBinary(extractDir);
      if (!found) return { ok: false, error: `Could not locate ${targetName} inside downloaded archive.` };

      const dest = path.join(this.binDir, targetName);
      const tmpDest = `${dest}.tmp`;
      fs.copyFileSync(found, tmpDest);
      if (process.platform !== 'win32') fs.chmodSync(tmpDest, 0o755);
      fs.renameSync(tmpDest, dest);

      await execFileAsync(dest, ['-version'], { timeout: 10_000 });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  async resolveVideoUrl(url: string): Promise<{ ok: boolean; json?: string; code?: string; message?: string }> {
    const { filePath } = this.resolveYtDlp();
    if (!filePath) {
      return {
        ok: false,
        code: 'ENGINE_UNAVAILABLE',
        message: 'yt-dlp is not installed yet. Click "Install yt-dlp" in Settings → Video sites or on the Add Video modal.',
      };
    }
    try {
      const { stdout } = await execFileAsync(
        filePath,
        ['--dump-single-json', '--no-warnings', '--no-playlist', url],
        { timeout: 45_000, maxBuffer: 16 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout) as Record<string, unknown>;
      const rawList: Array<Record<string, unknown>> =
        Array.isArray(parsed.formats) && parsed.formats.length > 0
          ? (parsed.formats as Array<Record<string, unknown>>)
          : typeof parsed.url === 'string'
            ? [parsed]
            : [];
      const trimmed = {
        id: parsed.id,
        title: parsed.title,
        uploader: parsed.uploader ?? parsed.channel,
        duration: parsed.duration,
        thumbnail: parsed.thumbnail,
        webpage_url: parsed.webpage_url ?? url,
        extractor_key: parsed.extractor_key,
        formats: rawList.map((f) => ({
          format_id: f.format_id ?? '0',
          ext: f.ext,
          url: f.url,
          vcodec: f.vcodec,
          acodec: f.acodec,
          width: f.width,
          height: f.height,
          fps: f.fps,
          filesize: f.filesize ?? f.filesize_approx,
          filesize_approx: f.filesize_approx,
          tbr: f.tbr,
          abr: f.abr,
          audio_channels: f.audio_channels,
          language_preference: f.language_preference,
          http_headers: f.http_headers,
          protocol: f.protocol,
        })),
      };
      return { ok: true, json: JSON.stringify(trimmed) };
    } catch (err) {
      return {
        ok: false,
        code: 'NETWORK',
        message: err instanceof Error ? err.message : 'yt-dlp failed to inspect this video link',
      };
    }
  }

  async muxMedia(videoPath: string, audioPath: string, outputPath: string): Promise<{ ok: boolean; error?: string }> {
    const ffmpeg = this.resolveFfmpeg();
    if (!ffmpeg) {
      return { ok: false, error: 'ffmpeg is not installed or on PATH. Install ffmpeg to merge separate video & audio tracks.' };
    }
    try {
      await execFileAsync(
        ffmpeg,
        ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', outputPath],
        { timeout: 10 * 60 * 1000 },
      );
      return { ok: true };
    } catch {
      // Fallback: re-encode audio to AAC if the container (e.g. .mp4) rejects copying a non-MP4 audio codec
      try {
        await execFileAsync(
          ffmpeg,
          ['-y', '-i', videoPath, '-i', audioPath, '-c:v', 'copy', '-c:a', 'aac', outputPath],
          { timeout: 10 * 60 * 1000 },
        );
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'ffmpeg muxing failed' };
      }
    }
  }
}
