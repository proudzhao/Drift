param(
    [Parameter(Mandatory = $true)]
    [string]$Version,

    [Parameter(Mandatory = $true)]
    [string]$Executable,

    [Parameter(Mandatory = $true)]
    [string]$ExtensionDirectory,

    [Parameter(Mandatory = $true)]
    [string]$OutputDirectory
)

$ErrorActionPreference = "Stop"

$normalizedVersion = $Version -replace "^v", ""
if ($normalizedVersion -notmatch "^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$") {
    throw "Invalid release version: $Version"
}

$executablePath = (Resolve-Path -LiteralPath $Executable).Path
$extensionPath = (Resolve-Path -LiteralPath $ExtensionDirectory).Path
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$requiredExtensions = @(
    "capture.js",
    "host.js",
    "manifest.json",
    "store-icon-128.png",
    "worker.js"
)

$extensionSources = @{
    "capture.js" = (Join-Path $extensionPath "capture.js")
    "host.js" = (Join-Path $extensionPath "local/host.js")
    "manifest.json" = (Join-Path $extensionPath "local/manifest.json")
    "store-icon-128.png" = (Join-Path $extensionPath "store-icon-128.png")
    "worker.js" = (Join-Path $extensionPath "worker.js")
}

foreach ($file in $requiredExtensions) {
    $source = $extensionSources[$file]
    if (-not (Test-Path -LiteralPath $source -PathType Leaf) -or (Get-Item -LiteralPath $source).Length -eq 0) {
        throw "Missing Chrome extension asset: $file"
    }
}

New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
$temporaryPath = Join-Path ([System.IO.Path]::GetTempPath()) ("drift-portable-" + [guid]::NewGuid().ToString("N"))
$stagingPath = Join-Path $temporaryPath "Drift"
$zipPath = Join-Path $outputPath ("drift-{0}-windows-x64-portable.zip" -f $normalizedVersion)

try {
    New-Item -ItemType Directory -Force -Path (Join-Path $stagingPath "chrome-extension") | Out-Null
    Copy-Item -LiteralPath $executablePath -Destination (Join-Path $stagingPath "drift.exe")
    New-Item -ItemType File -Path (Join-Path $stagingPath "portable.flag") | Out-Null
    foreach ($file in $requiredExtensions) {
        Copy-Item -LiteralPath $extensionSources[$file] -Destination (Join-Path $stagingPath "chrome-extension/$file")
    }

    if (Test-Path -LiteralPath $zipPath) {
        Remove-Item -LiteralPath $zipPath -Force
    }
    Compress-Archive -LiteralPath $stagingPath -DestinationPath $zipPath -CompressionLevel Optimal

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $entries = @($archive.Entries | ForEach-Object {
            $name = $_.FullName.Replace('\', '/')
            if (($name -ceq 'Drift/portable.flag') -ne ($_.Length -eq 0)) {
                throw "Unexpected portable file size: $name"
            }
            $name
        } | Sort-Object)
        $expected = @(
            "Drift/chrome-extension/capture.js",
            "Drift/chrome-extension/host.js",
            "Drift/chrome-extension/manifest.json",
            "Drift/chrome-extension/store-icon-128.png",
            "Drift/chrome-extension/worker.js",
            "Drift/drift.exe",
            "Drift/portable.flag"
        )
        $differences = @(Compare-Object $expected $entries -SyncWindow 0 -CaseSensitive)
        if ($differences.Count -ne 0) {
            throw "Portable ZIP contains unexpected entries"
        }
    }
    finally {
        $archive.Dispose()
    }
}
finally {
    if (Test-Path -LiteralPath $temporaryPath) {
        Remove-Item -LiteralPath $temporaryPath -Recurse -Force
    }
}

Write-Output $zipPath
