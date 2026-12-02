# Maglev Desktop

A desktop port of [Kaos599/Maglev](https://github.com/Kaos599/Maglev) for **Windows** and **macOS**.

Maglev Desktop brings together a fast BitTorrent client, multi-connection download manager, video downloader, subtitle finder, RSS feed reader, and an ad-blocking browser with live media sniffing — all in one app without bloat.

## Credits

This project is a desktop port of **[Maglev](https://github.com/Kaos599/Maglev)**, originally created for Android by **Harsh Dayal ([Kaos599](https://github.com/Kaos599))**.

The core download & torrent engine (`maglev-core`, powered by `librqbit`), search providers, subtitle providers, blocklists, and design system come from the original project. Here, the Android Kotlin host is replaced with an Electron + `napi-rs` desktop layer so the same Rust core runs natively on Windows and macOS.

Licensed under **GPL-3.0-only** — see [LICENSE](LICENSE).

---

## What It Does

- **Torrents & Magnets:** Powered by `librqbit` (Rust). Supports magnet links, `.torrent` files, file selection, piece priorities, tracker management, sequential downloading, and a 16×16 piece map.
- **Direct Links & Streams:** Multi-connection HTTP/HTTPS downloads with pause/resume, plus native HLS (`.m3u8`) and DASH (`.mpd`) stream saving.
- **Video Sites:** Download from YouTube, Instagram, X/Twitter, TikTok, Dailymotion, Bilibili, Reddit, Vimeo, Twitch, and more using `yt-dlp` and `ffmpeg`.
- **Built-in Ad-Free Browser:** Chromium-based multi-tab browser with 42k+ ad/tracker/miner domains blocked, HTTPS-first, popup blocking, private tabs, and a live **Detected Media & Files** tray that captures video/audio/file URLs along with their `Referer`, `User-Agent`, and cookies.
- **Torrent Search & RSS Feeds:** Search across built-in torrent sources at once or subscribe to RSS feeds.
- **Subtitles & AI Assistant:** Search and download subtitles for downloaded video files, plus an optional Bring-Your-Own-Key assistant (keys stored in your OS keychain).

---

## Installing & Running

### Option 1: Prebuilt Releases (Recommended)
Grab the latest build from the **[Releases](https://github.com/KRISHNA-HI/maglev-desktop/releases/latest)** page:
- **Windows:**
  - `Maglev.Setup.1.2.1.exe` — standard Windows installer
  - `Maglev.1.2.1.exe` — portable version (no install needed, just run it)
- **macOS:**
  - `Maglev-1.2.1-arm64.dmg` — open the `.dmg` and drag **Maglev** into **Applications**

> **Note on unsigned builds:** Because these community builds aren't signed with a paid Apple/Microsoft developer certificate yet:
> - **Windows:** SmartScreen may say *"Windows protected your PC"* — click **More info → Run anyway**. (If Windows 11 **Smart App Control** is enabled in strict mode, it blocks unsigned `.node` native addons.)
> - **macOS:** If macOS says the app is damaged or from an unidentified developer, run:
>   ```bash
>   xattr -cr /Applications/Maglev.app
>   ```

### Setting up Video Downloads (`yt-dlp` & `ffmpeg`)
To keep the installer slim, `yt-dlp` and `ffmpeg` aren't baked into the `.exe` / `.dmg`. You can install both with **one click** inside the app:
1. Open **Settings → Video Sites** (or click the prompt in the **Add Link / Video** popup).
2. Click **Install yt-dlp** (downloads and verifies SHA-256 automatically).
3. Click **Install ffmpeg** (needed for merging separate HD video + audio tracks like 720p/1080p/1440p/4K YouTube videos).

---

## Building from Source

If you prefer to compile everything yourself (or contribute):

### Prerequisites
- **Node.js 22+** and **npm**
- **Rust** (`rustup` / `cargo`)
- **Windows:** Visual Studio 2022 Build Tools (*Desktop development with C++* workload)
- **macOS:** Xcode Command Line Tools (`xcode-select --install`)

### Build & Run
```bash
git clone https://github.com/KRISHNA-HI/maglev-desktop.git
cd maglev-desktop

npm install
npm run build:native   # Compiles native/maglev-node into native/maglev-node/maglev_node.node
npm start              # Builds TypeScript + Vite UI and launches Electron
```

### Packaging Installers
```bash
npm run dist:win       # Outputs Windows installer & portable .exe to release/
npm run dist:mac       # Outputs macOS .dmg to release/ (run on macOS)
```

---

## Notes & Limitations
- Sites that require login for higher resolutions (like Bilibili HD streams) currently fall back to guest quality unless you pass a direct/logged-in stream.
- All downloads default to `~/Downloads/Maglev` (changeable in Settings).
