@echo off
rem Sets up ComfyUI on this PC for Chroma Likeness and Handy Adaptive (Marinara Engine extensions):
rem installs or updates ComfyUI, downloads FLUX.2 Klein 9B (an adult finetune) with its text encoder and VAE,
rem makes a "Start ComfyUI for Likeness" shortcut that phones on your Tailscale network can reach, and opens
rem port 8188 for your Tailscale and home network only. Safe to run again: it skips what is already there.
setlocal
title ComfyUI setup for Likeness
set "LIKENESS_SETUP=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText($env:LIKENESS_SETUP); $i=$s.IndexOf('#'+'PS1START'); iex $s.Substring($i)"
echo.
pause
exit /b
#PS1START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Say($text, $color) { if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text } }
function Ask($question, $default) {
    $a = Read-Host "$question"
    if ([string]::IsNullOrWhiteSpace($a)) { return $default }
    return $a.Trim()
}
# Asks where to install ComfyUI and returns a full, usable folder path. Accepts what people actually type or paste:
# quotes from "Copy as path", forward slashes, a bare drive (D: or D:\), a trailing \, %USERPROFILE%, or an existing
# folder (ComfyUI then goes inside it). Asks again, with the reason, until the answer works.
function Get-InstallFolder {
    $default = "$env:USERPROFILE\ComfyUI_windows_portable"
    while ($true) {
        Say ''
        Say 'Where should ComfyUI be installed? It needs about 30 GB with the models.'
        Say "  Press Enter for $default"
        Say '  or type a folder on another drive, for example  D:\AI   (ComfyUI goes inside it).'
        Say '  If ComfyUI is already installed somewhere, type that folder to use it.'
        $a = Read-Host 'Folder'
        if ([string]::IsNullOrWhiteSpace($a)) { $a = $default }
        $a = [Environment]::ExpandEnvironmentVariables($a.Trim().Trim('"', "'").Trim()) -replace '/', '\'
        if ($a -match '^[A-Za-z]:$') { $a += '\' }
        if ($a -notmatch '^[A-Za-z]:\\') { Say '  That isn''t a full folder path. Start with a drive letter, for example D:\AI or C:\Users\you\ComfyUI_windows_portable.' Yellow; continue }
        try { $full = [IO.Path]::GetFullPath($a) } catch { Say "  Windows can't use that folder name: $($_.Exception.Message) Try again." Yellow; continue }
        $root = $full.Substring(0, 3)
        if (-not (Test-Path $root)) { Say "  There is no drive $root on this PC. Try again." Yellow; continue }
        $full = $full.TrimEnd('\')
        if (Test-Path "$full\ComfyUI\main.py") { Say "  Found ComfyUI in $full; using it." Green; return $full }
        if (Test-Path "$full\ComfyUI_windows_portable\ComfyUI\main.py") { Say "  Found ComfyUI in $full\ComfyUI_windows_portable; using it." Green; return "$full\ComfyUI_windows_portable" }
        if ($full.Length -le 2) { $full = $root + 'ComfyUI_windows_portable' }
        elseif ((Test-Path $full) -and -not (Test-Path "$full\ComfyUI\main.py") -and (Get-ChildItem $full -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { $full = Join-Path $full 'ComfyUI_windows_portable' }
        if ((Test-Path $full) -and -not (Get-ChildItem $full -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { Remove-Item $full -Force }
        if (Test-Path $full) { Say "  $full already exists and isn't empty. Choose another folder." Yellow; continue }
        try {
            $parentDir = Split-Path $full -Parent
            New-Item -ItemType Directory -Force -Path $parentDir -ErrorAction Stop | Out-Null
            $probe = Join-Path $parentDir ('likeness-write-test-' + [Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $probe -ErrorAction Stop | Out-Null; Remove-Item $probe -Force
        } catch { Say "  Windows won't let this setup write to $parentDir (it may need administrator rights). Choose a folder in your user folder or on another drive." Yellow; continue }
        $freeGB = [math]::Floor((Get-PSDrive $root.Substring(0, 1)).Free / 1GB)
        if ($freeGB -lt 30 -and -not (Yes "  Only $freeGB GB free on $root (about 30 GB needed). Use it anyway?" $false)) { continue }
        Say "  ComfyUI will be installed in $full" Green
        return $full
    }
}
function Yes($question, $defaultYes) {
    $hint = 'y/N'; if ($defaultYes) { $hint = 'Y/n' }
    $a = Read-Host "$question [$hint]"
    if ([string]::IsNullOrWhiteSpace($a)) { return [bool]$defaultYes }
    return $a.Trim().ToLower().StartsWith('y')
}

Say ''
Say '=== ComfyUI setup for Chroma Likeness and Handy Adaptive ===' Cyan
Say 'This installs (or updates) ComfyUI and downloads FLUX.2 Klein 9B, about 18 GB in total.'
Say 'Run it again any time: files already in place are skipped, and broken downloads resume.'
Say ''

# ---------------------------------------------------------------- 1. find or install ComfyUI
$portable = $null
$desktopModels = $null
$docs = [Environment]::GetFolderPath('MyDocuments')
$candidates = @(
    "$env:USERPROFILE\ComfyUI_windows_portable", "C:\ComfyUI_windows_portable", "C:\AI\ComfyUI_windows_portable",
    "D:\ComfyUI_windows_portable", "D:\AI\ComfyUI_windows_portable", "$env:USERPROFILE\Desktop\ComfyUI_windows_portable",
    "$env:USERPROFILE\Downloads\ComfyUI_windows_portable", "$docs\ComfyUI_windows_portable", "$env:USERPROFILE\Documents\ComfyUI_windows_portable"
)
foreach ($c in $candidates) { if (Test-Path "$c\ComfyUI\main.py") { $portable = $c; break } }
if (-not $portable) {
    foreach ($drive in (Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Free -gt 0 })) {
        $found = Get-ChildItem -Path ($drive.Root) -Directory -ErrorAction SilentlyContinue | ForEach-Object {
            Get-ChildItem -Path $_.FullName -Directory -Filter 'ComfyUI_windows_portable*' -ErrorAction SilentlyContinue
        } | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" } | Select-Object -First 1
        if ($found) { $portable = $found.FullName; break }
    }
}
if (-not $portable) { foreach ($d in @("$docs\ComfyUI\models", "$env:USERPROFILE\Documents\ComfyUI\models")) { if (-not $desktopModels -and (Test-Path $d)) { $desktopModels = $d } } }

if ($portable) {
    Say "Found ComfyUI (portable) at $portable" Green
} elseif ($desktopModels) {
    Say "Found ComfyUI Desktop's models folder at $desktopModels" Green
} else {
    Say 'No ComfyUI found on this PC.' Yellow
    $target = Get-InstallFolder
    $parent = Split-Path $target -Parent
    if (Test-Path "$target\ComfyUI\main.py") { $portable = $target } else {
    Say 'Looking up the newest ComfyUI release...'
    $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/comfyanonymous/ComfyUI/releases/latest' -Headers @{ 'User-Agent' = 'likeness-setup' }
    $asset = $rel.assets | Where-Object { $_.name -like 'ComfyUI_windows_portable_nvidia*.7z' } | Select-Object -First 1
    if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -like 'ComfyUI_windows_portable*.7z' } | Select-Object -First 1 }
    if (-not $asset) { throw 'Could not find the Windows portable download on GitHub. Download it by hand from github.com/comfyanonymous/ComfyUI/releases, extract it, and run this setup again.' }
    $archive = Join-Path $env:TEMP $asset.name
    Say "Downloading $($asset.name) ($([math]::Round($asset.size / 1GB, 1)) GB)..."
    & curl.exe -L --fail --retry 5 -C - -o "$archive" "$($asset.browser_download_url)"
    if ($LASTEXITCODE -ne 0) { throw 'The ComfyUI download failed. Check the internet connection and run the setup again (it resumes).' }
    Say 'Unpacking (a few minutes)...'
    $extracted = $false
    try { & tar.exe -xf "$archive" -C "$parent"; if ($LASTEXITCODE -eq 0) { $extracted = $true } } catch { }
    if (-not $extracted) {
        $seven = "$env:ProgramFiles\7-Zip\7z.exe"
        if (-not (Test-Path $seven)) {
            Say 'Installing 7-Zip to unpack it...'
            & winget install --id 7zip.7zip -e --silent --accept-package-agreements --accept-source-agreements | Out-Null
        }
        if (-not (Test-Path $seven)) { throw "Could not unpack $archive. Install 7-Zip (7-zip.org), unpack the file into $parent, then run this setup again." }
        & $seven x "$archive" "-o$parent" -y | Out-Null
    }
    $unpacked = Get-ChildItem -Path $parent -Directory -Filter 'ComfyUI_windows_portable*' | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" } | Select-Object -First 1
    if (-not $unpacked) { throw "Unpacking finished but no ComfyUI folder was found in $parent." }
    if ($unpacked.FullName -ne $target -and -not (Test-Path $target)) { Rename-Item $unpacked.FullName (Split-Path $target -Leaf); $portable = $target } else { $portable = $unpacked.FullName }
    Remove-Item $archive -ErrorAction SilentlyContinue
    Say "ComfyUI installed at $portable" Green
    }
}

# ---------------------------------------------------------------- 2. update ComfyUI (FLUX.2 Klein needs a 2026 ComfyUI)
if ($portable -and (Test-Path "$portable\update\update.py")) {
    Say 'Updating ComfyUI (FLUX.2 Klein needs a recent version)...'
    Push-Location "$portable\update"
    # Windows PowerShell turns a program's warnings into errors when this script stops on errors, so relax that here
    # and judge by the exit code instead.
    $ErrorActionPreference = 'Continue'
    & "$portable\python_embeded\python.exe" .\update.py "..\ComfyUI\" *> $null
    if ($LASTEXITCODE -ne 0) { Say "  The update reported a problem (code $LASTEXITCODE). If pictures fail with 'too old for FLUX.2', run update\update_comfyui.bat in the ComfyUI folder." Yellow }
    Pop-Location
    Say 'Updating ComfyUI''s Python packages (can take a few minutes with no output)...'
    & "$portable\python_embeded\python.exe" -s -m pip install -q -r "$portable\ComfyUI\requirements.txt" *> $null
    if ($LASTEXITCODE -ne 0) { Say "  The package update reported a problem (code $LASTEXITCODE). If ComfyUI then won't start, run update\update_comfyui_and_python_dependencies.bat in the ComfyUI folder." Yellow }
    $ErrorActionPreference = 'Stop'
}
$models = $desktopModels
if ($portable) { $models = "$portable\ComfyUI\models" }
foreach ($d in 'diffusion_models', 'text_encoders', 'vae', 'checkpoints') { New-Item -ItemType Directory -Force -Path "$models\$d" | Out-Null }

# ---------------------------------------------------------------- 3. model files
Say ''
Say 'The adult FLUX.2 Klein model (PornMaster Flux.2 Klein 9B) is on Civitai, which needs a free API key for adult downloads:' Cyan
Say '  civitai.com (or civitai.red) -> your profile picture -> Account settings -> API Keys -> Add API key. Copy it.'
$civitaiKey = ''
$kleinFile = "$models\diffusion_models\pornmaster_flux2_klein_9b_turbo_v4_fp8.safetensors"
$lustifyFile = "$models\checkpoints\lustifySDXLNSFW_endgame.safetensors"
$haveLustify = (Get-ChildItem "$models\checkpoints" -Filter '*lustify*' -ErrorAction SilentlyContinue | Measure-Object).Count -gt 0
if (-not (Test-Path $kleinFile)) { $civitaiKey = Ask 'Paste your Civitai API key (it is only used for these downloads, never saved)' '' }
$wantLustify = $false
if (-not $haveLustify) { $wantLustify = Yes 'Also download Lustify (SDXL, 7 GB)? Not needed: FLUX.2 Klein does new pictures too.' $false }

function Get-Model($name, $dest, $urls, $minBytes, $auth) {
    if ((Test-Path $dest) -and ((Get-Item $dest).Length -ge $minBytes)) { Say "  [ok] $name is already there" Green; return $true }
    $part = "$dest.part"
    foreach ($u in $urls) {
        Say "  Downloading $name ..."
        $cargs = @('-L', '--fail', '--retry', '5', '--retry-delay', '3', '-C', '-', '-o', $part)
        $target = $u
        if ($auth) { $cargs += @('-H', "Authorization: Bearer $auth"); $target = "$($u)?token=$auth" }
        $cargs += $target
        & curl.exe @cargs
        if ($LASTEXITCODE -eq 0 -and (Test-Path $part) -and ((Get-Item $part).Length -ge $minBytes)) {
            Move-Item -Force $part $dest
            Say "  [ok] $name" Green
            return $true
        }
        if ((Test-Path $part) -and ((Get-Item $part).Length -lt 1MB)) { Remove-Item $part -ErrorAction SilentlyContinue }
    }
    return $false
}

# Look up the newest "turbo fp8" version of PornMaster Flux2 Klein (not int8, which needs a custom node);
# fall back to V4 turbo fp8 (version 2973304) if Civitai can't be asked.
$kleinUrls = @()
if (-not (Test-Path $kleinFile)) {
    foreach ($site in 'https://civitai.com', 'https://civitai.red') {
        try {
            $info = Invoke-RestMethod -Uri "$site/api/v1/models/2382648" -Headers @{ Authorization = "Bearer $civitaiKey"; 'User-Agent' = 'likeness-setup' } -TimeoutSec 30
            $v = $info.modelVersions | Where-Object { $_.name -match 'turbo' -and $_.name -match 'fp8' -and $_.name -notmatch 'int8|bf16' } | Select-Object -First 1
            if ($v) { Say "  Newest version on Civitai: $($v.name) (id $($v.id))"; $kleinUrls += "$site/api/download/models/$($v.id)"; break }
        } catch { }
    }
}
$kleinUrls += @('https://civitai.com/api/download/models/2973304', 'https://civitai.red/api/download/models/2973304')
$ok = $true
$r = Get-Model 'FLUX.2 Klein 9B (PornMaster turbo, fp8, ~9 GB)' $kleinFile $kleinUrls 5GB $civitaiKey
if (-not $r) {
    $ok = $false
    Say '  The Klein model did not download (a wrong or missing Civitai key, or Civitai is busy).' Yellow
    Say "  Download PornMaster Flux.2 Klein 9B, version 'V4 turbo fp8', from civitai.red/models/2382648 in your browser," Yellow
    Say "  save it as $kleinFile and run this setup again." Yellow
}
$r = Get-Model 'Text encoder (Qwen3 8B fp8, ~8 GB)' "$models\text_encoders\qwen_3_8b_fp8mixed.safetensors" @('https://huggingface.co/Comfy-Org/flux2-klein-9B/resolve/main/split_files/text_encoders/qwen_3_8b_fp8mixed.safetensors') 4GB $null
if (-not $r) { $ok = $false; Say '  The text encoder did not download. Run the setup again; it resumes.' Yellow }
$haveVae = (Test-Path "$models\vae\flux2-vae.safetensors") -or (Test-Path "$models\vae\full_encoder_small_decoder.safetensors")
if (-not $haveVae) {
    $r = Get-Model 'FLUX.2 VAE (~320 MB)' "$models\vae\flux2-vae.safetensors" @('https://huggingface.co/Comfy-Org/flux2-dev/resolve/main/split_files/vae/flux2-vae.safetensors') 100MB $null
    if (-not $r) { $r = Get-Model 'FLUX.2 small-decoder VAE (~240 MB)' "$models\vae\full_encoder_small_decoder.safetensors" @('https://huggingface.co/black-forest-labs/FLUX.2-small-decoder/resolve/main/full_encoder_small_decoder.safetensors') 100MB $null }
    if (-not $r) { $ok = $false; Say '  The VAE did not download. Run the setup again.' Yellow }
} else { Say '  [ok] FLUX.2 VAE is already there' Green }
if ($wantLustify) {
    if (-not $civitaiKey) { $civitaiKey = Ask 'Paste your Civitai API key for Lustify' '' }
    $r = Get-Model 'Lustify ENDGAME (SDXL, ~7 GB)' $lustifyFile @('https://civitai.com/api/download/models/1094291', 'https://civitai.red/api/download/models/1094291') 5GB $civitaiKey
    if (-not $r) { Say '  Lustify did not download; it is optional, so this is fine.' Yellow }
}

# ---------------------------------------------------------------- 4. start shortcut, firewall, address
$tsExe = "$env:ProgramFiles\Tailscale\tailscale.exe"
$tsIp = ''
if (Test-Path $tsExe) { try { $tsIp = (& $tsExe ip -4 2>$null | Select-Object -First 1).Trim() } catch { } }
if ($portable) {
    $start = "$portable\Start ComfyUI for Likeness.bat"
    $lines = @(
        '@echo off',
        'rem Made by the Likeness setup: ComfyUI reachable from your phone (Tailscale) for Chroma Likeness and Handy Adaptive.',
        'cd /d "%~dp0"',
        '.\python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --listen --enable-cors-header',
        'pause'
    )
    Set-Content -Path $start -Value $lines -Encoding ASCII
    try {
        $sh = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\Start ComfyUI for Likeness.lnk")
        $sh.TargetPath = $start; $sh.WorkingDirectory = $portable; $sh.IconLocation = "$portable\python_embeded\python.exe,0"; $sh.Save()
        Say 'Made a desktop shortcut: "Start ComfyUI for Likeness".' Green
    } catch { Say "Made $start (start ComfyUI with it)." Green }
} else {
    Say ''
    Say 'ComfyUI Desktop: in its Settings -> Server-Config, set the listen address (Host) to 0.0.0.0, turn on the CORS header with *,' Yellow
    Say '  keep port 8188 and restart ComfyUI. If those settings are missing, install the portable version instead: move' Yellow
    Say '  the Documents\ComfyUI folder aside and run this setup again.' Yellow
}

Say ''
Say 'Opening port 8188 for your Tailscale and home network only (Windows asks for permission once)...'
$rule = "New-NetFirewallRule -DisplayName 'ComfyUI for Likeness (8188)' -Direction Inbound -Protocol TCP -LocalPort 8188 -Action Allow -Profile Any -RemoteAddress @('100.64.0.0/10','LocalSubnet') | Out-Null"
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($rule))
if (-not (Get-NetFirewallRule -DisplayName 'ComfyUI for Likeness (8188)' -ErrorAction SilentlyContinue)) {
    try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile -EncodedCommand $encoded" } catch { }
}
if (Get-NetFirewallRule -DisplayName 'ComfyUI for Likeness (8188)' -ErrorAction SilentlyContinue) { Say '  [ok] Port 8188 is open to Tailscale and your home network.' Green }
else { Say '  The firewall rule was not added (permission declined?). Run the setup again, or allow Python when Windows asks.' Yellow }
# A "block" rule for Python (from clicking Cancel on an earlier Windows Firewall prompt) beats any "allow" rule.
$blocks = Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*python*' }
if ($blocks) { Say '  Windows Firewall has a rule BLOCKING Python. Open "Windows Defender Firewall with Advanced Security" -> Inbound Rules, and delete the "python" rules marked with a red circle.' Yellow }

Say ''
if ($ok) { Say '=== Done ===' Green } else { Say '=== Almost done: fix the items in yellow above, then run this setup again ===' Yellow }
Say '1. Start ComfyUI with the "Start ComfyUI for Likeness" shortcut and leave its window open. If Windows Firewall asks, tick Private and Public and click Allow (never Cancel).'
if ($tsIp) {
    Say "2. In Chroma Likeness and Handy Adaptive, the ComfyUI address is:  http://$($tsIp):8188" Cyan
    Say '   (If Marinara runs on this same PC, the extensions fill this in by themselves.)'
} else {
    Say '2. In Chroma Likeness and Handy Adaptive, use this PC''s Tailscale address with port 8188, for example http://100.x.y.z:8188.'
    Say '   (If Marinara runs on this same PC, the extensions fill this in by themselves.)'
}
Say '3. In Chroma Likeness: Settings -> Picture provider: ComfyUI -> Refresh model lists -> Save -> Test generation + edit.'
Say '   In Handy Adaptive: Pictures -> Image connection: ComfyUI on your PC -> Check ComfyUI.'
if ($portable -and (Yes 'Start ComfyUI now?' $true)) { Start-Process -FilePath "$portable\Start ComfyUI for Likeness.bat" -WorkingDirectory $portable }
