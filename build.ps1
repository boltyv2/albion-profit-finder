# Builds "Albion Profit Finder.exe" and reader\SpecReader.exe with the C# compiler that comes with Windows. Nothing to install.
# .\build.ps1 -Only reader leaves the program itself alone: Windows trusts a file less every time it changes.
param([ValidateSet('all', 'reader')] [string]$Only = 'all')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$icon = Join-Path $here 'launcher\app.ico'

$reader = Join-Path $here 'reader\SpecReader.exe'
New-Item -ItemType Directory -Force (Split-Path $reader) | Out-Null
& $csc /nologo /target:exe /optimize+ "/out:$reader" (Join-Path $here 'launcher\SpecReader.cs')
if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
Write-Host "Built $reader"
if ($Only -eq 'reader') { return }

if (-not (Test-Path $icon)) {
    # The logo from public/icon.svg, in the same coordinates, drawn at the sizes Windows asks for.
    # From 48 pixels it sits on a dark tile. Below that the pennant fills the icon, or the arrow gets too thin to see.
    Add-Type -AssemblyName System.Drawing
    function New-Brush($hex) { New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($hex)) }
    $gold = New-Brush '#f4bb4a'; $silver = New-Brush '#c5d3e8'; $dark = New-Brush '#161c28'
    $images = foreach ($size in 16, 20, 24, 32, 40, 48, 64, 128, 256) {
        $bmp = New-Object System.Drawing.Bitmap $size, $size
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = 'AntiAlias'
        $g.PixelOffsetMode = 'Half'
        $edge = 0
        if ($size -ge 48) {
            $edge = [Math]::Round($size * 0.13)
            $r = $size * 0.36
            $tile = New-Object System.Drawing.Drawing2D.GraphicsPath
            $tile.AddArc(0, 0, $r, $r, 180, 90); $tile.AddArc($size - $r, 0, $r, $r, 270, 90)
            $tile.AddArc($size - $r, $size - $r, $r, $r, 0, 90); $tile.AddArc(0, $size - $r, $r, $r, 90, 90)
            $tile.CloseFigure()
            $g.FillPath($dark, $tile)
        }
        $scale = ($size - 2 * $edge) / 682
        function Get-Points($text) {
            , [System.Drawing.PointF[]]@($text -split ' ' | ForEach-Object { $p = $_ -split ','; New-Object System.Drawing.PointF([float]($edge + ([float]$p[0] - 171) * $scale), [float]($edge + ([float]$p[1] - 171) * $scale)) })
        }
        # The straight sides land on whole pixels, which keeps them sharp.
        $left = $edge + [Math]::Round(42 * $scale)
        $l = 171 + ($left - $edge) / $scale
        $r = 1024 - $l
        $g.FillPolygon($gold, (Get-Points "$l,171 $r,171 $r,853 512,704 $l,853"))
        $g.FillRectangle($silver, [float]$left, [float]$edge, [float]($size - 2 * $left), [float][Math]::Max(1, [Math]::Round(42 * $scale)))
        $arrow = Get-Points '299,616 425,455 544,495 620,398 568,358 725,314 725,480 671,438 567,572 448,531 350,656'
        $g.FillPolygon($dark, $arrow)
        if ($size -lt 32) { $g.DrawPolygon((New-Object System.Drawing.Pen $dark, 0.6), $arrow) } # A touch bolder, or it fades.
        $g.Dispose()
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        , @($size, $ms.ToArray())
    }
    $out = New-Object System.IO.BinaryWriter ([System.IO.File]::Create($icon))
    $out.Write([uint16]0); $out.Write([uint16]1); $out.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    foreach ($i in $images) {
        $side = [byte]($i[0] % 256)
        $out.Write($side); $out.Write($side); $out.Write([byte]0); $out.Write([byte]0)
        $out.Write([uint16]1); $out.Write([uint16]32); $out.Write([uint32]$i[1].Length); $out.Write([uint32]$offset)
        $offset += $i[1].Length
    }
    foreach ($i in $images) { $out.Write([byte[]]$i[1]) }
    $out.Close()
}

$exe = Join-Path $here 'Albion Profit Finder.exe'
& $csc /nologo /target:winexe /optimize+ "/out:$exe" "/win32icon:$icon" /r:System.Windows.Forms.dll /r:System.dll (Join-Path $here 'launcher\Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
Write-Host "Built $exe"
