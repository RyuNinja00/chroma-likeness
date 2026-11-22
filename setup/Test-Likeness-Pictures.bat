@echo off
rem Test pictures on this PC with the same FLUX.2 Klein settings Chroma Likeness and Handy Adaptive use.
rem Needs ComfyUI running (the "Start ComfyUI for Likeness" shortcut). Pictures are saved in Pictures\Likeness tests
rem and opened. It also adds two ready-made test workflows to ComfyUI's Workflows panel, for testing inside ComfyUI.
setlocal
title Likeness picture test
set "LIKENESS_TEST=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText($env:LIKENESS_TEST); $i=$s.IndexOf('#'+'PS1START'); iex $s.Substring($i)"
echo.
pause
exit /b
#PS1START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
trap {
    Write-Host ''
    Write-Host "Test stopped: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Send this message to Claude if it is not clear what to do.' -ForegroundColor Yellow
    exit 1
}
function Say($text, $color) { if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text } }
$base = 'http://127.0.0.1:8188'
function Comfy-Up { try { $null = Invoke-RestMethod "$base/system_stats" -TimeoutSec 4; return $true } catch { return $false } }
function Comfy-Choices($node, $field) {
    try {
        $spec = (Invoke-RestMethod "$base/object_info/$node" -TimeoutSec 30).$node.input.required.$field
        if ($spec[0] -is [string] -and $spec[0] -eq 'COMBO') { return @($spec[1].options) }
        return @($spec[0])
    } catch { return @() }
}
function Comfy-HasNode($node) { try { return [bool](Invoke-RestMethod "$base/object_info/$node" -TimeoutSec 30).$node } catch { return $false } }

Say ''
Say '=== Likeness picture test ===' Cyan
Say 'Makes pictures on this PC with exactly the settings Chroma Likeness and Handy Adaptive use, saves them in'
Say 'Pictures\Likeness tests and opens them, so you can check quality and speed before using the extensions.'

# ---------------------------------------------------------------- ComfyUI running?
while (-not (Comfy-Up)) {
    Say ''
    Say 'ComfyUI is not running.' Yellow
    Say '  Start it with the "Start ComfyUI for Likeness" shortcut on the desktop and wait until its window shows'
    Say '  a line starting "To see the GUI go to". (The first start after the setup can take a minute or two.)'
    $a = Read-Host 'Then press Enter here (or type q to quit)'
    if ($a -match '^\s*q') { exit 0 }
}
Say '[ok] ComfyUI is running' Green

# ---------------------------------------------------------------- the model files (same choice as the extensions)
$isBase = { param($n) ($n -match '(?i)base') -and ($n -notmatch '(?i)turbo|distill') }
$klein = @(Comfy-Choices 'UNETLoader' 'unet_name' | Where-Object { $_ -match '(?i)klein|flux[-_.]?2' } | Sort-Object { [int](& $isBase $_) })
$encoders = Comfy-Choices 'CLIPLoader' 'clip_name'
$encoder = @($encoders | Where-Object { $_ -match '(?i)qwen[-_]?3[-_]?8b' -and $_ -match '(?i)fp8' }) + @($encoders | Where-Object { $_ -match '(?i)qwen[-_]?3[-_]?8b' }) | Select-Object -First 1
$vaes = Comfy-Choices 'VAELoader' 'vae_name'
$vae = @($vaes | Where-Object { $_ -match '(?i)flux2[-_]?vae' }) + @($vaes | Where-Object { $_ -match '(?i)full[-_]encoder[-_]small[-_]decoder' }) | Select-Object -First 1
$problems = @()
if (-not ((Comfy-HasNode 'ReferenceLatent') -and (Comfy-HasNode 'EmptyFlux2LatentImage') -and (Comfy-HasNode 'Flux2Scheduler'))) { $problems += 'This ComfyUI is too old for FLUX.2 Klein: close it and run the setup again (it updates ComfyUI).' }
if (-not $klein.Count) { $problems += 'No FLUX.2 Klein model in ComfyUI\models\diffusion_models: run the setup again.' }
if (-not $encoder) { $problems += 'The text encoder (qwen_3_8b_fp8mixed.safetensors) is missing from ComfyUI\models\text_encoders: run the setup again.' }
if (-not $vae) { $problems += 'The FLUX.2 VAE (flux2-vae.safetensors) is missing from ComfyUI\models\vae: run the setup again.' }
if ($problems.Count) {
    Say ''
    foreach ($p in $problems) { Say "[problem] $p" Red }
    Say 'If you just added a file, restart ComfyUI first: it only looks for files when it starts.' Yellow
    exit 1
}
$unet = $klein[0]
Say "[ok] Using $unet, $encoder and $vae" Green

# ---------------------------------------------------------------- add the test workflows to ComfyUI's Workflows panel
$repo = 'https://raw.githubusercontent.com/RyuNinja00/chroma-likeness/main/docs/comfyui/ui/'
$added = @()
foreach ($wf in 'Likeness test - new picture (FLUX.2 Klein).json', 'Likeness test - same person from a picture (FLUX.2 Klein).json') {
    try {
        $text = (Invoke-WebRequest ($repo + [Uri]::EscapeDataString($wf)) -UseBasicParsing -TimeoutSec 30).Content
        if ($text -is [byte[]]) { $text = [Text.Encoding]::UTF8.GetString($text) }
        $text = $text.Replace('pornmaster_flux2_klein_9b_turbo_fp8.safetensors', $unet.Replace('\', '\\')).Replace('qwen_3_8b_fp8mixed.safetensors', $encoder.Replace('\', '\\')).Replace('flux2-vae.safetensors', $vae.Replace('\', '\\'))
        $null = Invoke-RestMethod -Method Post -Uri ("$base/userdata/" + [Uri]::EscapeDataString("workflows/$wf") + '?overwrite=true') -Body ([Text.Encoding]::UTF8.GetBytes($text)) -ContentType 'application/json' -TimeoutSec 30
        $added += $wf -replace '\.json$', ''
    } catch { }
}
if ($added.Count) {
    Say '[ok] Test workflows are in ComfyUI''s Workflows panel (updated with your file names):' Green
    foreach ($a in $added) { Say "       $a" }
    Say '     In ComfyUI: click the Workflows icon on the left side (or press W), open one, then press Run.'
    Say '     If ComfyUI was already open in the browser, refresh that page first.'
} else { Say '  (Could not add the test workflows to ComfyUI''s Workflows panel; the tests here still work.)' Yellow }

# ---------------------------------------------------------------- picture runs
# Same graph as Chroma Likeness's kleinGraph() and the same speed rules (kleinSpeed): keep them in step.
# Anatomy as Chroma Likeness does it: a positive line in the prompt, and a short negative prompt (only counts above CFG 1).
$anatomy = ' Each person has one head, one body, two arms, two legs and two hands with five fingers each, in natural proportions.'
$negative = 'extra heads, two heads, extra faces, duplicate body, conjoined bodies, extra limbs, extra arms, extra legs, extra hands, extra fingers, missing fingers, fused fingers, deformed hands, distorted face, bad anatomy, unnatural proportions, child, underage'
function Klein-Graph([string]$text, [int]$w, [int]$h, [int]$steps, [double]$cfg, [string[]]$refs) {
    $g = [ordered]@{}
    $g['1'] = @{ class_type = 'UNETLoader'; inputs = @{ unet_name = $unet; weight_dtype = 'default' } }
    $model = @('1', 0)
    if ($unet -match '(?i)[-_.]kv[-_.]') { $g['15'] = @{ class_type = 'FluxKVCache'; inputs = @{ model = $model } }; $model = @('15', 0) }
    $g['2'] = @{ class_type = 'CLIPLoader'; inputs = @{ clip_name = $encoder; type = 'flux2'; device = 'default' } }
    $g['3'] = @{ class_type = 'VAELoader'; inputs = @{ vae_name = $vae } }
    $g['4'] = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $text; clip = @('2', 0) } }
    if ($cfg -gt 1) { $g['5'] = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $negative; clip = @('2', 0) } } }
    else { $g['5'] = @{ class_type = 'ConditioningZeroOut'; inputs = @{ conditioning = @('4', 0) } } }
    $pos = @('4', 0); $neg = @('5', 0); $i = 0
    foreach ($r in $refs) {
        $n = 20 + $i * 10; $i++
        $g["$n"] = @{ class_type = 'LoadImage'; inputs = @{ image = $r } }
        $g["$($n + 1)"] = @{ class_type = 'ImageScaleToTotalPixels'; inputs = @{ image = @("$n", 0); upscale_method = 'lanczos'; megapixels = 1; resolution_steps = 1 } }
        $g["$($n + 2)"] = @{ class_type = 'VAEEncode'; inputs = @{ pixels = @("$($n + 1)", 0); vae = @('3', 0) } }
        $g["$($n + 3)"] = @{ class_type = 'ReferenceLatent'; inputs = @{ conditioning = $pos; latent = @("$($n + 2)", 0) } }
        $g["$($n + 4)"] = @{ class_type = 'ReferenceLatent'; inputs = @{ conditioning = $neg; latent = @("$($n + 2)", 0) } }
        $pos = @("$($n + 3)", 0); $neg = @("$($n + 4)", 0)
    }
    $g['6'] = @{ class_type = 'EmptyFlux2LatentImage'; inputs = @{ width = $w; height = $h; batch_size = 1 } }
    $g['7'] = @{ class_type = 'Flux2Scheduler'; inputs = @{ steps = $steps; width = $w; height = $h } }
    $g['8'] = @{ class_type = 'KSamplerSelect'; inputs = @{ sampler_name = 'euler' } }
    $g['9'] = @{ class_type = 'RandomNoise'; inputs = @{ noise_seed = (Get-Random -Minimum 1 -Maximum 2147483647) } }
    $g['10'] = @{ class_type = 'CFGGuider'; inputs = @{ model = $model; positive = $pos; negative = $neg; cfg = $cfg } }
    $g['11'] = @{ class_type = 'SamplerCustomAdvanced'; inputs = @{ noise = @('9', 0); guider = @('10', 0); sampler = @('8', 0); sigmas = @('7', 0); latent_image = @('6', 0) } }
    $g['12'] = @{ class_type = 'VAEDecode'; inputs = @{ samples = @('11', 0); vae = @('3', 0) } }
    $g['13'] = @{ class_type = 'PreviewImage'; inputs = @{ images = @('12', 0) } }
    return $g
}
function Klein-Speed([bool]$editing) {
    if (($unet -match '(?i)base') -and ($unet -notmatch '(?i)turbo|distill')) { return @{ steps = 24; cfg = 3.5; name = 'base file: 24 steps, CFG 3.5' } }
    if ($script:detailed) { return @{ steps = 8; cfg = 1.5; name = 'Detailed: 8 steps, CFG 1.5' } }
    if ($editing) { return @{ steps = 4; cfg = 2; name = 'Fast: 4 steps, CFG 2' } }
    return @{ steps = 4; cfg = 1.3; name = 'Fast: 4 steps, CFG 1.3' }
}
function Upload([string]$file) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $out = & curl.exe -s -F "image=@$file" -F 'subfolder=likeness' -F 'overwrite=true' "$base/upload/image"
    $ErrorActionPreference = $old
    try { $r = ($out -join '') | ConvertFrom-Json } catch { throw "ComfyUI did not accept $file as a picture." }
    if (-not $r.name) { throw "ComfyUI did not accept $file as a picture." }
    if ($r.subfolder) { return "$($r.subfolder)/$($r.name)" } else { return $r.name }
}
function Make-Picture([string]$text, [string[]]$refs, [string]$label) {
    $sp = Klein-Speed ($refs.Count -gt 0)
    $graph = Klein-Graph ($text + $anatomy) 896 1152 $sp.steps $sp.cfg $refs
    $json = @{ prompt = $graph; client_id = 'likeness-test' } | ConvertTo-Json -Depth 12 -Compress
    Say "Drawing ($($sp.name)). The first picture after starting ComfyUI also loads the model: 20-60 s extra." Cyan
    $clock = [Diagnostics.Stopwatch]::StartNew()
    try { $q = Invoke-RestMethod -Method Post -Uri "$base/prompt" -Body ([Text.Encoding]::UTF8.GetBytes($json)) -ContentType 'application/json' -TimeoutSec 60 }
    catch { $msg = $_.ErrorDetails.Message; if (-not $msg) { $msg = $_.Exception.Message }; throw "ComfyUI refused the job: $msg" }
    $id = $q.prompt_id
    while ($true) {
        Start-Sleep -Milliseconds 800
        if ($clock.Elapsed.TotalMinutes -gt 10) { throw 'ComfyUI is still working after 10 minutes. Look at the ComfyUI window for errors.' }
        try { $h = Invoke-RestMethod "$base/history/$id" -TimeoutSec 30 } catch { continue }
        $job = $h.$id
        if (-not $job) { continue }
        if ($job.status.status_str -eq 'error') {
            $err = ($job.status.messages | Where-Object { $_[0] -eq 'execution_error' } | Select-Object -First 1)
            $why = if ($err) { $err[1].exception_message } else { 'unknown error' }
            if ($why -match '(?i)out of memory') { $why += ' (close games or other programs using the graphics card and try again)' }
            throw "ComfyUI stopped with an error: $why"
        }
        $img = $null
        foreach ($o in $job.outputs.PSObject.Properties) { if ($o.Value.images) { $img = $o.Value.images[0]; break } }
        if (-not $img) { if ($job.status.completed) { throw 'ComfyUI finished but made no picture.' }; continue }
        $folder = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'Likeness tests'
        New-Item -ItemType Directory -Force -Path $folder | Out-Null
        $file = Join-Path $folder ("{0:yyyy-MM-dd HH.mm.ss} {1}.png" -f (Get-Date), $label)
        $u = "$base/view?filename=$([Uri]::EscapeDataString($img.filename))&subfolder=$([Uri]::EscapeDataString([string]$img.subfolder))&type=$($img.type)"
        Invoke-WebRequest $u -OutFile $file -UseBasicParsing -TimeoutSec 60
        $clock.Stop()
        Say ("[ok] Done in {0:N1} seconds. Saved as {1}" -f $clock.Elapsed.TotalSeconds, $file) Green
        Start-Process $file
        return $file
    }
}

$script:detailed = $false
$last = $null
$anchor = 'All people shown are adults.'
while ($true) {
    $quality = 'Fast (4 steps)'; if ($script:detailed) { $quality = 'Detailed (8 steps)' }
    Say ''
    Say "What would you like to test?   Quality: $quality" Cyan
    Say '  1  A new picture from a description (like a new character)'
    if ($last) { Say '  2  The same person from the last picture, in a new scene (like a hearted picture)' }
    Say '  3  The same person from a picture file you choose, in a new scene'
    Say '  4  Switch quality between Fast and Detailed'
    Say '  q  Quit'
    $c = (Read-Host 'Type a number and press Enter').Trim().ToLower()
    try {
        if ($c -eq '1') {
            $d = Read-Host 'Describe the picture (Enter = a sample: a woman at a cafe window)'
            if ([string]::IsNullOrWhiteSpace($d)) { $d = 'Photo of a 28-year-old woman with long wavy auburn hair and green eyes, sitting by a cafe window, soft daylight, realistic smartphone photo.' }
            $last = Make-Picture "$anchor $d" @() 'new picture'
        } elseif ($c -eq '2' -or $c -eq '3') {
            $refFile = $last
            if ($c -eq '3' -or -not $refFile) {
                $refFile = (Read-Host 'Picture file (tip: Shift+right-click the file -> Copy as path, then right-click here to paste)').Trim().Trim('"', "'")
                if (-not (Test-Path $refFile)) { Say "  There is no file at $refFile" Yellow; continue }
            }
            $d = Read-Host 'Describe the new scene (Enter = a sample: laughing on a beach at sunset)'
            if ([string]::IsNullOrWhiteSpace($d)) { $d = 'she is laughing on a beach at sunset, wind in her hair, white linen shirt, realistic smartphone photo.' }
            Say '  Sending the picture to ComfyUI as reference image 1...'
            $name = Upload $refFile
            $last = Make-Picture "$anchor Keep the person from image 1: same face, hair, eyes and body. New photo: $d" @($name) 'same person'
        } elseif ($c -eq '4') {
            $script:detailed = -not $script:detailed
        } elseif ($c -eq 'q') {
            Say 'Your test pictures are in Pictures\Likeness tests.'
            exit 0
        } else { Say '  Type 1, 2, 3, 4 or q.' Yellow }
    } catch {
        Say "  [problem] $($_.Exception.Message)" Red
        Say '  You can try again, or send this message to Claude.' Yellow
    }
}
