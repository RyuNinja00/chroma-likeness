@echo off
rem Sets up ComfyUI on this PC for Chroma Likeness and Handy Adaptive (Marinara Engine extensions):
rem installs or updates ComfyUI, downloads FLUX.2 Klein 9B (an adult finetune) with its text encoder and VAE,
rem makes a "Start ComfyUI for Likeness" shortcut that your phone can reach over Tailscale, opens port 8188 for
rem Tailscale and your home network only, then starts ComfyUI and checks that everything works.
rem Safe to run again: finished steps are skipped and interrupted downloads resume.
setlocal
title ComfyUI setup for Likeness
set "LIKENESS_SETUP=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText($env:LIKENESS_SETUP); $i=$s.IndexOf('#'+'PS1START'); iex $s.Substring($i)"
echo.
echo You can close this window now.
pause
exit /b
#PS1START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
# Any unexpected error: say what happened in plain words instead of a wall of red, and stop.
trap {
    Write-Host ''
    Write-Host "Setup stopped: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Fix that (or send this message to Claude), then run the setup again. Finished steps are skipped.' -ForegroundColor Yellow
    exit 1
}

function Say($text, $color) { if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text } }
function Step($text) { Write-Host ''; Write-Host "--- $text" -ForegroundColor Cyan }
function Yes($question, $defaultYes) {
    $hint = 'y/n, Enter = no'; if ($defaultYes) { $hint = 'y/n, Enter = yes' }
    $a = Read-Host "$question ($hint)"
    if ([string]::IsNullOrWhiteSpace($a)) { return [bool]$defaultYes }
    return $a.Trim().ToLower().StartsWith('y')
}
function Wait-Enter($text) { [void](Read-Host "$text Then press Enter here") }
# Runs a program without letting its warnings stop the setup; returns its exit code.
function Run-Quiet([string]$exe, [string[]]$arguments) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & $exe @arguments *> $null; return $LASTEXITCODE } catch { return -1 } finally { $ErrorActionPreference = $old }
}
function Free-GB($path) {
    try { $d = Get-PSDrive ((Resolve-Path $path).Path.Substring(0, 1)); return [math]::Floor($d.Free / 1GB) } catch { return 999 }
}
function Comfy-HasNode($base, $node) { try { return [bool](Invoke-RestMethod "$base/object_info/$node" -TimeoutSec 30).$node } catch { return $false } }
function Comfy-Up($base) { try { $null = Invoke-RestMethod "$base/system_stats" -TimeoutSec 4; return $true } catch { return $false } }
# A ComfyUI dropdown's choices: [list, {...}] (older nodes) or ["COMBO", {options}] (newer nodes).
function Comfy-Choices($base, $node, $field) {
    try {
        $spec = (Invoke-RestMethod "$base/object_info/$node" -TimeoutSec 30).$node.input.required.$field
        if ($spec[0] -is [string] -and $spec[0] -eq 'COMBO') { return @($spec[1].options) }
        return @($spec[0])
    } catch { return @() }
}

# Asks where to install ComfyUI and returns a full, usable folder path. Accepts what people actually type or paste:
# quotes from "Copy as path", forward slashes, a bare drive (D: or D:\), a trailing \, %USERPROFILE%, an existing
# folder (ComfyUI then goes inside it) or an existing ComfyUI (used as it is). Asks again, with the reason.
function Get-InstallFolder {
    $default = "$env:USERPROFILE\ComfyUI_windows_portable"
    while ($true) {
        Say ''
        Say 'Where should ComfyUI be installed? It needs about 30 GB with the models.'
        Say "  Press Enter for $default"
        Say '  or type a folder, for example  D:\AI   (ComfyUI goes inside it). A drive with more free space is fine.'
        Say '  If ComfyUI is already installed somewhere, type that folder to use it.'
        $a = Read-Host 'Folder'
        if ([string]::IsNullOrWhiteSpace($a)) { $a = $default }
        $a = [Environment]::ExpandEnvironmentVariables($a.Trim().Trim('"', "'").Trim()) -replace '/', '\'
        if ($a -match '^[A-Za-z]:$') { $a += '\' }
        if ($a -notmatch '^[A-Za-z]:\\') { Say '  That isn''t a full folder path. Start with a drive letter, for example D:\AI' Yellow; continue }
        try { $full = [IO.Path]::GetFullPath($a) } catch { Say "  Windows can't use that folder name ($($_.Exception.Message)). Try again." Yellow; continue }
        $root = $full.Substring(0, 3)
        if (-not (Test-Path $root)) { Say "  There is no drive $root on this PC. Try again." Yellow; continue }
        $full = $full.TrimEnd('\')
        if (Test-Path "$full\ComfyUI\main.py") { Say "  Found ComfyUI in $full; using it." Green; return $full }
        if (Test-Path "$full\ComfyUI_windows_portable\ComfyUI\main.py") { Say "  Found ComfyUI in $full\ComfyUI_windows_portable; using it." Green; return "$full\ComfyUI_windows_portable" }
        if ($full.Length -le 2) { $full = $root + 'ComfyUI_windows_portable' }
        # A ComfyUI folder left half-unpacked by an interrupted run: offer to clear it rather than install inside it.
        $cleaned = $false
        foreach ($maybe in @($full, (Join-Path $full 'ComfyUI_windows_portable'))) {
            if ((Test-Path "$maybe\python_embeded") -or ((Test-Path "$maybe\ComfyUI") -and -not (Test-Path "$maybe\ComfyUI\main.py"))) {
                Say "  $maybe looks like an unfinished ComfyUI install from an earlier run." Yellow
                if (Yes '  Delete it and install a fresh copy there?' $true) {
                    try { Remove-Item $maybe -Recurse -Force -ErrorAction Stop; $full = $maybe; $cleaned = $true }
                    catch { Say "  Couldn't delete it (is ComfyUI or a file from it still open?). Close it and try again." Yellow }
                    break
                }
            }
        }
        if (-not $cleaned -and (Test-Path $full) -and (Get-ChildItem $full -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { $full = Join-Path $full 'ComfyUI_windows_portable' }
        if ((Test-Path $full) -and -not (Get-ChildItem $full -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { Remove-Item $full -Force }
        if (Test-Path $full) { Say "  $full already exists and isn't empty. Choose another folder." Yellow; continue }
        $parentDir = Split-Path $full -Parent
        try {
            New-Item -ItemType Directory -Force -Path $parentDir -ErrorAction Stop | Out-Null
            $probe = Join-Path $parentDir ('likeness-write-test-' + [Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $probe -ErrorAction Stop | Out-Null; Remove-Item $probe -Force
        } catch { Say "  Windows won't let this setup write to $parentDir (it would need administrator rights). Choose a folder in your user folder or on another drive." Yellow; continue }
        $free = Free-GB $parentDir
        if ($free -lt 30 -and -not (Yes "  Only $free GB free on $root and about 30 GB are needed. Use it anyway?" $false)) { continue }
        Say "  ComfyUI will be installed in $full" Green
        return $full
    }
}

# ================================================================ 0. what this does, what you need
Say ''
Say '=== ComfyUI setup for Chroma Likeness and Handy Adaptive ===' Cyan
Say 'This puts ComfyUI with the FLUX.2 Klein 9B model on this PC, so both Marinara extensions can make pictures here for free.'
Say ''
Say 'What it does:'
Say '  1. Finds ComfyUI on this PC, or installs it (about 2 GB), and updates it.'
Say '  2. Downloads the model files, about 18 GB (roughly 15-60 minutes, depending on your internet).'
Say '  3. Makes a desktop shortcut "Start ComfyUI for Likeness" and opens port 8188 to your own devices only.'
Say '  4. Starts ComfyUI and checks that everything works, then shows the address to put in the extensions.'
Say ''
Say 'Have ready:'
Say '  - A free Civitai account that is allowed to see adult content, and its API key (the setup shows where to get it).'
Say '  - About 30 GB of free disk space.'
Say '  - Tailscale on this PC and on your phone, signed in to the same account (tailscale.com), if you use Marinara from your phone.'
Say ''
Say 'Already ran it before? That is fine: every step first checks what is already there, says "[ok] ... already" and skips it.'
Say 'Nothing is installed or downloaded twice, and an interrupted download continues where it stopped.'
Wait-Enter 'Ready?'

# ================================================================ 1. find or install ComfyUI
Step 'Step 1 of 4: ComfyUI'
Say 'Looking for ComfyUI on this PC...'
$portable = $null
$desktopModels = $null
$docs = [Environment]::GetFolderPath('MyDocuments')
$candidates = @(
    "$env:USERPROFILE\ComfyUI_windows_portable", "C:\ComfyUI_windows_portable", "C:\AI\ComfyUI_windows_portable",
    "D:\ComfyUI_windows_portable", "D:\AI\ComfyUI_windows_portable", "$env:USERPROFILE\Desktop\ComfyUI_windows_portable",
    "$env:USERPROFILE\Downloads\ComfyUI_windows_portable", "$docs\ComfyUI_windows_portable"
)
foreach ($c in $candidates) { if (Test-Path "$c\ComfyUI\main.py") { $portable = $c; break } }
if (-not $portable) {
    # Local hard drives only (a disconnected network drive would hang here), one and two folder levels deep.
    $drives = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction SilentlyContinue | ForEach-Object { $_.DeviceID + '\' })
    foreach ($root in $drives) {
        $found = Get-ChildItem -Path $root -Directory -Filter 'ComfyUI_windows_portable*' -ErrorAction SilentlyContinue | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" } | Select-Object -First 1
        if (-not $found) {
            $found = Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                Get-ChildItem -Path $_.FullName -Directory -Filter 'ComfyUI_windows_portable*' -ErrorAction SilentlyContinue
            } | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" } | Select-Object -First 1
        }
        if ($found) { $portable = $found.FullName; break }
    }
}
if ($portable -and -not (Yes "Found ComfyUI at $portable. Use this one?" $true)) { $portable = $null }
if (-not $portable) { foreach ($d in @("$docs\ComfyUI\models", "$env:USERPROFILE\Documents\ComfyUI\models")) { if (-not $desktopModels -and (Test-Path $d)) { $desktopModels = $d } } }
if ($desktopModels) {
    Say "Found the ComfyUI Desktop app (models in $desktopModels)." Green
    Say '  The portable version is recommended: this setup can then start it the right way for your phone by itself.'
    Say '  With the Desktop app you have to change two of its settings by hand (shown at the end).'
    if (-not (Yes 'Use the Desktop app anyway?' $false)) { $desktopModels = $null }
}

if ($portable) {
    Say "  [ok] ComfyUI is already installed at $portable, so nothing is downloaded or installed for it." Green
    Get-ChildItem $env:TEMP -Filter 'ComfyUI_windows_portable*.7z*' -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue; Say "  Removed a leftover download from an earlier run ($($_.Name)) to free space." }
} elseif ($desktopModels) {
    Say '  [ok] Using the ComfyUI Desktop app that is already installed.' Green
} else {
    Say 'No ComfyUI to use yet, so the setup will install the portable version.'
    $target = Get-InstallFolder
    $parent = Split-Path $target -Parent
    if (Test-Path "$target\ComfyUI\main.py") { $portable = $target }
    else {
        Say 'Looking up the newest ComfyUI release...'
        try { $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/comfyanonymous/ComfyUI/releases/latest' -Headers @{ 'User-Agent' = 'likeness-setup' } -TimeoutSec 60 }
        catch { throw 'GitHub did not answer (no internet, or too many requests). Wait a few minutes and run the setup again.' }
        $asset = $rel.assets | Where-Object { $_.name -like 'ComfyUI_windows_portable_nvidia*.7z' } | Select-Object -First 1
        if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -like 'ComfyUI_windows_portable*.7z' } | Select-Object -First 1 }
        if (-not $asset) { throw 'The Windows download was not found on GitHub. Download "ComfyUI_windows_portable_nvidia" from github.com/comfyanonymous/ComfyUI/releases, unpack it, and run this setup again (type its folder when asked).' }
        $archive = Join-Path $env:TEMP $asset.name
        if ((Test-Path $archive) -and (Get-Item $archive).Length -eq $asset.size) { Say "  [ok] $($asset.name) was already downloaded by an earlier run" Green }
        else {
            if (Test-Path $archive) { Say "  Continuing the earlier download ($([math]::Round((Get-Item $archive).Length / 1GB, 1)) of $([math]::Round($asset.size / 1GB, 1)) GB done)." }
            else { Say "Downloading $($asset.name) ($([math]::Round($asset.size / 1GB, 1)) GB). The progress line shows the speed and time left." }
            & curl.exe -L --fail --retry 5 -C - -o "$archive" "$($asset.browser_download_url)"
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path $archive) -or (Get-Item $archive).Length -ne $asset.size) { throw 'The ComfyUI download stopped. Check the internet connection and run the setup again; it continues where it stopped.' }
        }
        Say 'Unpacking. This takes a few minutes with no progress shown; please wait.'
        $extracted = ((Run-Quiet 'tar.exe' @('-xf', $archive, '-C', $parent)) -eq 0) -and [bool](Get-ChildItem -Path $parent -Directory -Filter 'ComfyUI_windows_portable*' | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" })
        if (-not $extracted) {
            $seven = @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
            if (-not $seven -and (Get-Command winget -ErrorAction SilentlyContinue)) {
                Say 'Windows can''t unpack this file type by itself, so the setup is installing 7-Zip (free) to do it.'
                Say 'If Windows asks "Do you want to allow this app to make changes?", click Yes.' Yellow
                [void](Run-Quiet 'winget' @('install', '--id', '7zip.7zip', '-e', '--silent', '--accept-package-agreements', '--accept-source-agreements'))
                $seven = @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
            }
            if (-not $seven) { throw "Windows can't unpack $archive by itself. Install 7-Zip from 7-zip.org, then run this setup again." }
            if ((Run-Quiet $seven @('x', $archive, "-o$parent", '-y')) -ne 0) { throw "7-Zip could not unpack $archive (the download may be damaged). Delete that file and run the setup again." }
        }
        $unpacked = Get-ChildItem -Path $parent -Directory -Filter 'ComfyUI_windows_portable*' | Where-Object { Test-Path "$($_.FullName)\ComfyUI\main.py" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $unpacked) { throw "Unpacking finished but no ComfyUI folder appeared in $parent." }
        if ($unpacked.FullName -ne $target -and -not (Test-Path $target)) { Rename-Item $unpacked.FullName (Split-Path $target -Leaf); $portable = $target } else { $portable = $unpacked.FullName }
        Remove-Item $archive -ErrorAction SilentlyContinue
        Say "ComfyUI installed at $portable" Green
    }
}

# Update (FLUX.2 Klein needs a ComfyUI from 2026). Not while ComfyUI is running: its files would be locked.
function Comfy-Version($dir) { try { return ((Get-Content "$dir\ComfyUI\comfyui_version.py" -Raw) -replace '(?s).*__version__\s*=\s*["'']([^"'']+)["''].*', '$1').Trim() } catch { return '' } }
if ($portable -and (Test-Path "$portable\update\update.py")) {
    if (Comfy-Up 'http://127.0.0.1:8188') {
        Say '  ComfyUI is running right now, so the update check is skipped this time (its files are in use).' Yellow
        Say '  The check at the end tells you if it is too old; if so, close ComfyUI and run this setup again.' Yellow
    } else {
        $before = Comfy-Version $portable
        Say "Checking for a ComfyUI update (installed: $before)..."
        Push-Location "$portable\update"
        $code = Run-Quiet "$portable\python_embeded\python.exe" @('.\update.py', '..\ComfyUI\')
        Pop-Location
        $after = Comfy-Version $portable
        if ($code -ne 0) { Say "  The update check reported a problem (code $code). The check at the end tells you if ComfyUI is too old." Yellow }
        elseif ($after -eq $before) { if ($after) { Say "  [ok] ComfyUI is already up to date (version $after)" Green } else { Say '  [ok] ComfyUI update check finished' Green } }
        else { Say "  [ok] ComfyUI updated from $before to $after" Green }
        # Python packages only change with ComfyUI, so they're only checked after an update (or if never checked).
        $stamp = "$portable\ComfyUI\.likeness-packages-$after"
        if ($after -and (Test-Path $stamp)) { Say '  [ok] ComfyUI''s Python packages already match this version' Green }
        else {
            Say 'Updating ComfyUI''s Python packages for this version (a few minutes, no progress shown; please wait)...'
            $code = Run-Quiet "$portable\python_embeded\python.exe" @('-s', '-m', 'pip', 'install', '-q', '-r', "$portable\ComfyUI\requirements.txt")
            if ($code -ne 0) { Say "  The package update reported a problem (code $code). If ComfyUI won't start later, run update\update_comfyui_and_python_dependencies.bat in the ComfyUI folder." Yellow }
            else { Say '  [ok] Python packages are up to date' Green; Get-ChildItem "$portable\ComfyUI" -Filter '.likeness-packages-*' -Force -ErrorAction SilentlyContinue | Remove-Item -Force; if ($after) { Set-Content $stamp 'ok' } }
        }
    }
}
$models = $desktopModels
if ($portable) { $models = "$portable\ComfyUI\models" }
foreach ($d in 'diffusion_models', 'text_encoders', 'vae', 'checkpoints') { New-Item -ItemType Directory -Force -Path "$models\$d" | Out-Null }

# ================================================================ 2. model files
Step 'Step 2 of 4: model files'
function Find-Model($folder, $pattern, $minBytes) {
    Get-ChildItem "$models\$folder" -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $pattern -and $_.Name -notmatch '\.part$' -and $_.Length -ge $minBytes } | Select-Object -First 1
}
function Get-Model($name, $dest, $urls, $minBytes, $auth) {
    if ((Test-Path $dest) -and ((Get-Item $dest).Length -ge $minBytes)) { Say "  [ok] $name is already there" Green; return $true }
    $part = "$dest.part"
    if (Test-Path $part) { Say "  Continuing the earlier download of $name ($([math]::Round((Get-Item $part).Length / 1GB, 1)) GB already done)." }
    foreach ($u in $urls) {
        Say "  Downloading $name. The progress line shows the speed and time left."
        $cargs = @('-L', '--fail', '--retry', '5', '--retry-delay', '3', '-C', '-', '-o', $part)
        $url = $u
        if ($auth) { $cargs += @('-H', "Authorization: Bearer $auth"); $url = "$($u)?token=$auth" }
        $cargs += $url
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

# What is already there (any FLUX.2 Klein file counts, so one you downloaded yourself isn't fetched again).
# Only files ComfyUI can load by itself count (.gguf needs an add-on), and a slow undistilled "base" file doesn't count.
$kleinHave = Find-Model 'diffusion_models' '(?i)^(?!.*base(?!.*(turbo|distill))).*klein.*\.(safetensors|sft)$' 4GB
$encoderHave = Find-Model 'text_encoders' '(?i)qwen[-_]?3[-_]?8b.*\.safetensors$' 4GB
$vaeHave = Find-Model 'vae' '(?i)(flux2[-_]?vae|full[-_]encoder[-_]small[-_]decoder).*\.safetensors$' 100MB
$lustifyHave = Find-Model 'checkpoints' '(?i)lustify.*\.safetensors$' 4GB
$need = 0
if (-not $kleinHave) { $need += 10 }
if (-not $encoderHave) { $need += 9 }
if (-not $vaeHave) { $need += 1 }
$wantLustify = $false
if ($lustifyHave) { Say "  [ok] Lustify is already there ($($lustifyHave.Name))" Green }
else { $wantLustify = Yes 'Also download Lustify (an SDXL model, 7 GB)? Not needed: FLUX.2 Klein makes new pictures too.' $false }
if ($wantLustify) { $need += 7 }
$free = Free-GB $models
if ($need -eq 0) { Say '  [ok] All model files are already there: nothing to download.' Green }
elseif ($free -lt $need + 2) {
    Say "  This drive has $free GB free; the downloads need about $need GB." Yellow
    if (-not (Yes '  Continue anyway?' $false)) { throw "Not enough disk space on $($models.Substring(0, 2)). Free some space, or run the setup again and install ComfyUI on another drive." }
}

$civitaiKey = ''
if ($kleinHave -and -not $wantLustify) { Say '  [ok] No Civitai key needed: the Civitai model is already there.' Green }
if (-not $kleinHave -or $wantLustify) {
    Say ''
    Say 'The adult FLUX.2 Klein model (PornMaster Flux.2 Klein 9B) comes from Civitai, which needs your API key:' Cyan
    Say '  1. Sign in at civitai.com (or civitai.red). No account yet? Sign up there, it is free.'
    Say '  2. Profile picture -> Account settings: make sure adult (mature) content is turned ON, or the download is refused.'
    Say '  3. Same page -> API Keys -> Add API key -> give it any name -> copy the key it shows.'
    Say '  4. Click in this window and paste it with a RIGHT-CLICK (Ctrl+V may not work here), then press Enter.'
    while (-not $civitaiKey) {
        $civitaiKey = ([string](Read-Host 'Civitai API key (used only for these downloads, never saved; type skip to download it yourself)')).Trim().Trim('"', "'")
        if ($civitaiKey -eq 'skip') { $civitaiKey = ''; break }
        if ($civitaiKey -and $civitaiKey -notmatch '^[A-Za-z0-9_-]{16,}$') { Say '  That doesn''t look like a Civitai key (a long run of letters and numbers). Copy it again.' Yellow; $civitaiKey = '' }
        elseif (-not $civitaiKey) { Say '  Nothing was pasted. Right-click in this window to paste, or type skip.' Yellow }
    }
}

$ok = $true
if ($kleinHave) { Say "  [ok] FLUX.2 Klein is already there ($($kleinHave.Name))" Green }
elseif (-not $civitaiKey) {
    $ok = $false
    Say '  Skipped the Klein model. Download it yourself:' Yellow
    Say '    civitai.red/models/2382648 -> pick the newest "turbo fp8" version (not int8, not bf16) -> Download.' Yellow
    Say "    Move the file into $models\diffusion_models  then run this setup again." Yellow
} else {
    # The newest "turbo fp8" version of PornMaster Flux2 Klein (int8 needs an extra node; bf16 is too big for 12 GB),
    # falling back to V4 turbo fp8 (version 2973304) if Civitai can't be asked.
    $kleinUrls = @()
    foreach ($site in 'https://civitai.com', 'https://civitai.red') {
        try {
            $info = Invoke-RestMethod -Uri "$site/api/v1/models/2382648" -Headers @{ Authorization = "Bearer $civitaiKey"; 'User-Agent' = 'likeness-setup' } -TimeoutSec 30
            $v = $info.modelVersions | Where-Object { $_.name -match 'turbo' -and $_.name -match 'fp8' -and $_.name -notmatch 'int8|bf16' } | Select-Object -First 1
            if ($v) { Say "  Newest version on Civitai: $($v.name)"; $kleinUrls += "$site/api/download/models/$($v.id)"; break }
        } catch { }
    }
    $kleinUrls += @('https://civitai.com/api/download/models/2973304', 'https://civitai.red/api/download/models/2973304')
    # A partial download from an earlier run (also under the older file name) is continued, not started over.
    $kleinDest = "$models\diffusion_models\pornmaster_flux2_klein_9b_turbo_fp8.safetensors"
    $oldPart = Get-ChildItem "$models\diffusion_models" -Filter '*klein*.part' -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 1
    if ($oldPart) { $kleinDest = $oldPart.FullName -replace '\.part$', '' }
    $r = Get-Model 'FLUX.2 Klein 9B (PornMaster turbo fp8, about 9 GB)' $kleinDest $kleinUrls 4GB $civitaiKey
    if (-not $r) {
        $ok = $false
        Say '  The Klein model did not download. Usually: the key was copied wrong, or adult content is off in your Civitai settings.' Yellow
        Say '  Fix that and run the setup again, or download it yourself:' Yellow
        Say '    civitai.red/models/2382648 -> newest "turbo fp8" version -> Download,' Yellow
        Say "    move the file into $models\diffusion_models  and run this setup again." Yellow
    }
}
if ($encoderHave) { Say "  [ok] Text encoder is already there ($($encoderHave.Name))" Green }
else {
    $r = Get-Model 'Text encoder (Qwen3 8B fp8, about 8 GB)' "$models\text_encoders\qwen_3_8b_fp8mixed.safetensors" @('https://huggingface.co/Comfy-Org/flux2-klein-9B/resolve/main/split_files/text_encoders/qwen_3_8b_fp8mixed.safetensors') 4GB $null
    if (-not $r) { $ok = $false; Say '  The text encoder did not download. Run the setup again; it continues where it stopped.' Yellow }
}
if ($vaeHave) { Say "  [ok] FLUX.2 VAE is already there ($($vaeHave.Name))" Green }
else {
    $r = Get-Model 'FLUX.2 VAE (about 0.3 GB)' "$models\vae\flux2-vae.safetensors" @('https://huggingface.co/Comfy-Org/flux2-dev/resolve/main/split_files/vae/flux2-vae.safetensors') 100MB $null
    if (-not $r) { $r = Get-Model 'FLUX.2 small-decoder VAE (about 0.2 GB)' "$models\vae\full_encoder_small_decoder.safetensors" @('https://huggingface.co/black-forest-labs/FLUX.2-small-decoder/resolve/main/full_encoder_small_decoder.safetensors') 100MB $null }
    if (-not $r) { $ok = $false; Say '  The VAE did not download. Run the setup again.' Yellow }
}
if ($wantLustify) {
    if ($civitaiKey) {
        $r = Get-Model 'Lustify ENDGAME (SDXL, about 7 GB)' "$models\checkpoints\lustifySDXLNSFW_endgame.safetensors" @('https://civitai.com/api/download/models/1094291', 'https://civitai.red/api/download/models/1094291') 4GB $civitaiKey
        if (-not $r) { Say '  Lustify did not download. It is optional, so this is fine.' Yellow }
    } else { Say '  Lustify skipped (no Civitai key). It is optional.' Yellow }
}

# ================================================================ 3. shortcut, firewall, Tailscale
Step 'Step 3 of 4: shortcut and network'
$tsExe = "$env:ProgramFiles\Tailscale\tailscale.exe"
$tsIp = ''
if (Test-Path $tsExe) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { $tsIp = [string](& $tsExe ip -4 2>$null | Select-Object -First 1) } catch { }
    $ErrorActionPreference = $old
    $tsIp = $tsIp.Trim()
    if ($tsIp -match '^100\.') { Say "  [ok] Tailscale is on. This PC's Tailscale address is $tsIp" Green }
    else { $tsIp = ''; Say '  Tailscale is installed but not signed in. Open Tailscale (tray icon) and sign in with the same account as your phone.' Yellow }
} else {
    Say '  Tailscale is not installed on this PC. To use the extensions from your phone, install it from tailscale.com on this PC' Yellow
    Say '  and on your phone, signed in to the same account. (Not needed if you only use Marinara on this PC.)' Yellow
}
$start = $null
if ($portable) {
    $start = "$portable\Start ComfyUI for Likeness.bat"
    $lines = @(
        '@echo off',
        'rem Made by the Likeness setup: starts ComfyUI so your phone (over Tailscale) and the Marinara extensions can use it.',
        'rem Leave this window open while you chat. Close it to stop ComfyUI.',
        'title ComfyUI for Likeness (leave open)',
        'cd /d "%~dp0"',
        '.\python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --listen --enable-cors-header --port 8188',
        'pause'
    )
    $hadStart = Test-Path $start
    Set-Content -Path $start -Value $lines -Encoding ASCII
    $lnk = "$([Environment]::GetFolderPath('Desktop'))\Start ComfyUI for Likeness.lnk"
    if ($hadStart -and (Test-Path $lnk)) { Say '  [ok] The "Start ComfyUI for Likeness" shortcut is already on the desktop (refreshed, nothing new added)' Green }
    else { try {
        $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
        $sh.TargetPath = $start; $sh.WorkingDirectory = $portable; $sh.IconLocation = "$portable\python_embeded\python.exe,0"; $sh.Save()
        Say '  [ok] Desktop shortcut made: "Start ComfyUI for Likeness"' Green
    } catch { Say "  [ok] Made $start (double-click it to start ComfyUI)" Green } }
}
# The picture test tool: a copy next to ComfyUI and a desktop shortcut "Test Likeness pictures".
$testDir = $portable; if (-not $testDir) { $testDir = Split-Path $models -Parent }
$testBat = "$testDir\Test-Likeness-Pictures.bat"
$testUrl = 'https://raw.githubusercontent.com/RyuNinja00/chroma-likeness/main/setup/Test-Likeness-Pictures.bat'
$hadTest = Test-Path $testBat
try {
    $tmp = "$testBat.new"
    Invoke-WebRequest $testUrl -OutFile $tmp -UseBasicParsing -TimeoutSec 60
    if ((Get-Item $tmp).Length -gt 1000) { Move-Item -Force $tmp $testBat } else { Remove-Item $tmp -Force }
} catch { Remove-Item "$testBat.new" -Force -ErrorAction SilentlyContinue }
if (Test-Path $testBat) {
    $testLnk = "$([Environment]::GetFolderPath('Desktop'))\Test Likeness pictures.lnk"
    $hadLnk = Test-Path $testLnk
    try { $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($testLnk); $sh.TargetPath = $testBat; $sh.WorkingDirectory = $testDir; $sh.Save() } catch { }
    if ($hadTest -and $hadLnk) { Say '  [ok] The "Test Likeness pictures" shortcut is already on the desktop (tool refreshed to the newest version)' Green }
    else { Say '  [ok] Desktop shortcut made: "Test Likeness pictures" (makes test pictures with the extensions'' settings)' Green }
} else { Say '  Could not download the picture test tool (no internet?). It is optional: run the setup again later to get it.' Yellow }
$ruleName = 'ComfyUI for Likeness (8188)'
if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) { Say '  [ok] Port 8188 is already open to Tailscale and your home network' Green }
else {
    Say '  Opening port 8188 for Tailscale and your home network only.'
    Say '  Windows will ask "Do you want to allow this app to make changes to your device?": click Yes.' Yellow
    $rule = "New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Protocol TCP -LocalPort 8188 -Action Allow -Profile Any -RemoteAddress @('100.64.0.0/10','LocalSubnet') | Out-Null"
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($rule))
    try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile -EncodedCommand $encoded" } catch { }
    if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) { Say '  [ok] Port 8188 is open to Tailscale and your home network' Green }
    else { $ok = $false; Say '  The port was not opened (the Windows question was answered No). Run the setup again and click Yes.' Yellow }
}
# A "block" rule for Python (from clicking Cancel on an earlier Windows Firewall question) beats any "allow" rule.
$blocks = @(Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*python*' })
if ($blocks.Count) {
    $ok = $false
    Say '  Windows Firewall has a rule that BLOCKS Python (from an earlier "Cancel"). Your phone can''t reach ComfyUI until it is removed:' Yellow
    Say '    Start menu -> type "Windows Defender Firewall with Advanced Security" -> Inbound Rules ->' Yellow
    Say '    delete each "python" rule with a red circle -> run this setup again.' Yellow
}

# ================================================================ 4. start ComfyUI and check it
Step 'Step 4 of 4: start ComfyUI and check'
$base = 'http://127.0.0.1:8188'
$checked = $false
if ($portable -and (Yes 'Start ComfyUI now and check that everything works? (recommended)' $true)) {
    if (Comfy-Up $base) { Say '  [ok] ComfyUI is already running, so it is checked as it is.' Green }
    else {
        Start-Process -FilePath $start -WorkingDirectory $portable
        Say '  ComfyUI is starting in its own window. If Windows Firewall asks about Python there, tick Private AND Public and click Allow (never Cancel).' Yellow
        Say '  Waiting for it to be ready (up to 3 minutes; the first start after an update is the slowest)...'
        for ($i = 0; $i -lt 90 -and -not (Comfy-Up $base); $i++) { Start-Sleep -Seconds 2 }
    }
    $checked = $true
} elseif ($desktopModels -and (Comfy-Up $base)) { $checked = $true }
if ($checked) {
    if (-not (Comfy-Up $base)) {
        $ok = $false
        Say '  [problem] ComfyUI did not start. Look at the ComfyUI window for red error lines and send them to Claude.' Red
    } else {
        Say '  [ok] ComfyUI is running' Green
        $missing = @('ReferenceLatent', 'EmptyFlux2LatentImage', 'Flux2Scheduler') | Where-Object { -not (Comfy-HasNode $base $_) }
        if ($missing) { $ok = $false; Say '  [problem] This ComfyUI is too old for FLUX.2 Klein. Close ComfyUI, run update\update_comfyui.bat in its folder, then run this setup again.' Red }
        else { Say '  [ok] This ComfyUI supports FLUX.2 Klein' Green }
        if (Comfy-Choices $base 'UNETLoader' 'unet_name' | Where-Object { $_ -match '(?i)klein' }) { Say '  [ok] ComfyUI sees the FLUX.2 Klein model' Green } else { $ok = $false; Say '  [problem] ComfyUI does not see a FLUX.2 Klein model in models\diffusion_models.' Red }
        if (Comfy-Choices $base 'CLIPLoader' 'clip_name' | Where-Object { $_ -match '(?i)qwen[-_]?3[-_]?8b' }) { Say '  [ok] ComfyUI sees the text encoder' Green } else { $ok = $false; Say '  [problem] ComfyUI does not see the text encoder in models\text_encoders.' Red }
        if (Comfy-Choices $base 'VAELoader' 'vae_name' | Where-Object { $_ -match '(?i)flux2[-_]?vae|full[-_]encoder[-_]small[-_]decoder' }) { Say '  [ok] ComfyUI sees the FLUX.2 VAE' Green } else { $ok = $false; Say '  [problem] ComfyUI does not see the FLUX.2 VAE in models\vae.' Red }
        try { $cors = (Invoke-WebRequest "$base/system_stats" -Headers @{ Origin = 'http://phone.test' } -UseBasicParsing -TimeoutSec 10).Headers['Access-Control-Allow-Origin'] } catch { $cors = '' }
        if ($cors) { Say '  [ok] The extensions are allowed to talk to ComfyUI' Green }
        else { $ok = $false; Say '  [problem] ComfyUI was started without --enable-cors-header, so the extensions are refused. Close it and start it with the "Start ComfyUI for Likeness" shortcut.' Red }
        if ($tsIp) {
            if (Comfy-Up "http://$($tsIp):8188") { Say "  [ok] ComfyUI answers on the Tailscale address http://$($tsIp):8188" Green }
            else { $ok = $false; Say '  [problem] ComfyUI does not answer on the Tailscale address: it was started without --listen. Close it and use the shortcut.' Red }
        }
    }
}

# ================================================================ what to do next
Say ''
if ($ok) { Say '=== Setup finished: everything is ready ===' Green } else { Say '=== Almost done: fix the lines marked [problem] or in yellow above, then run this setup again ===' Yellow }
Say ''
Say 'Next steps:' Cyan
if ($portable) { Say '  1. Whenever you want pictures, start ComfyUI with the "Start ComfyUI for Likeness" desktop shortcut and leave its window open.' }
else {
    Say '  1. In the ComfyUI Desktop app: Settings -> Server-Config. Set the listen address (Host) to 0.0.0.0, the port to 8188' Yellow
    Say '     (the Desktop app uses 8000 by default) and turn on the CORS header with *. Restart it. If those settings are missing,' Yellow
    Say '     run this setup again and answer No to "Use the Desktop app anyway?" to install the portable version.' Yellow
}
if ($tsIp) { Say "  2. The ComfyUI address for the extensions is   http://$($tsIp):8188" Cyan }
else { Say '  2. The ComfyUI address for the extensions is this PC''s Tailscale address with :8188, for example http://100.101.102.103:8188' Cyan }
Say '     If you open Marinara from this PC''s address, the extensions fill it in by themselves.'
Say '  To try pictures on this PC first: double-click "Test Likeness pictures" on the desktop (ComfyUI must be running).'
Say '  It also adds two ready-made test workflows to ComfyUI''s Workflows panel (left side, or press W).'
Say '  3. In Marinara, import the extension ZIPs (Chroma Likeness 3.4.0 and Handy Adaptive 0.17.0), approve them, and reload the page.'
Say '  4. Chroma Likeness: Likeness panel -> Settings and diagnostics -> Picture provider: "ComfyUI on your PC" ->'
Say '     Refresh model lists -> Save settings -> Check connection -> Test generation + edit.'
Say '  5. Handy Adaptive: gear icon -> Pictures she sends -> Image connection: "ComfyUI on your PC" -> Check ComfyUI.'
Say 'The guide (LOCAL-COMFYUI.md) has the same steps and a troubleshooting table.'
