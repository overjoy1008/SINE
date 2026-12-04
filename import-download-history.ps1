[CmdletBinding()]
param(
    [string]$Destination = (Join-Path $env:USERPROFILE 'Downloads\SINE'),
    [string]$ArchivePath
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$downloadedArchive = $null
try {
    if (!$ArchivePath) {
        $downloadedArchive = [IO.Path]::GetTempFileName()
        # The legacy 48 kHz / 16-bit history is available in this snapshot.
        Invoke-WebRequest -UseBasicParsing -Uri 'https://codeload.github.com/overjoy1008/SINE/zip/06b6f56c2465f817a4457ba7d549450e0034c0db' -OutFile $downloadedArchive
        $ArchivePath = $downloadedArchive
    }

    $destinationRoot = [IO.Path]::GetFullPath($Destination)
    $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $ArchivePath).ProviderPath)
    try {
        $entries = @($zip.Entries | Where-Object FullName -Match '^SINE-[^/]+/download-history/[^/]+/[^/]+\.json$')
        if (!$entries.Count) { throw 'The archive contains no SINE download-history JSON files.' }

        $imported = 0
        foreach ($entry in $entries) {
            $pack, $filename = $entry.FullName.Split('/') | Select-Object -Last 2
            if ($pack -in @('.', '..') -or $pack.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
                $filename.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) {
                throw "Unexpected archive path: $($entry.FullName)"
            }
            $packFolder = Join-Path $destinationRoot $pack
            $target = Join-Path $packFolder $filename
            if (Test-Path -LiteralPath $target) { continue }

            [void][IO.Directory]::CreateDirectory($packFolder)
            $output = [IO.File]::Open($target, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
            try {
                try {
                    $inputStream = $entry.Open()
                    try { $inputStream.CopyTo($output) } finally { $inputStream.Dispose() }
                } finally {
                    $output.Dispose()
                }
                $imported++
            } catch {
                Remove-Item -LiteralPath $target
                throw
            }
        }
        [pscustomobject]@{
            Imported = $imported
            Existing = $entries.Count - $imported
            Destination = $destinationRoot
        }
    } finally {
        $zip.Dispose()
    }
} finally {
    if ($downloadedArchive) { Remove-Item -LiteralPath $downloadedArchive }
}
