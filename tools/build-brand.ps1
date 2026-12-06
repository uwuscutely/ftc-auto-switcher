param()
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$orange = [Drawing.ColorTranslator]::FromHtml('#F57E25')
$dark = [Drawing.ColorTranslator]::FromHtml('#231F20')

function Draw-Mark([Drawing.Graphics]$graphics, [int]$size, [Drawing.Color]$tileColor) {
    $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $state = $graphics.Save()
    $graphics.ScaleTransform($size / 64.0, $size / 64.0)
    $path = [Drawing.Drawing2D.GraphicsPath]::new()
    $tile = [Drawing.SolidBrush]::new($tileColor)
    $ink = [Drawing.SolidBrush]::new($dark)
    try {
        $path.AddArc(2, 2, 22, 22, 180, 90)
        $path.AddArc(40, 2, 22, 22, 270, 90)
        $path.AddArc(40, 40, 22, 22, 0, 90)
        $path.AddArc(2, 40, 22, 22, 90, 90)
        $path.CloseFigure()
        $graphics.FillPath($tile, $path)
        $graphics.FillRectangle($ink, 13, 21, 26, 22)
        $graphics.FillPolygon($ink, [Drawing.Point[]]@(
            [Drawing.Point]::new(37, 28), [Drawing.Point]::new(51, 20),
            [Drawing.Point]::new(51, 44), [Drawing.Point]::new(37, 36)
        ))
        $graphics.FillPolygon($tile, [Drawing.Point[]]@(
            [Drawing.Point]::new(20, 28), [Drawing.Point]::new(32, 32),
            [Drawing.Point]::new(20, 36)
        ))
    } finally {
        $ink.Dispose()
        $tile.Dispose()
        $path.Dispose()
        $graphics.Restore($state)
    }
}

function New-Mark([int]$size, [Drawing.Color]$color) {
    $bitmap = [Drawing.Bitmap]::new($size, $size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try { Draw-Mark $graphics $size $color }
    finally { $graphics.Dispose() }
    $bitmap
}

$iconPath = Join-Path $root 'assets/app-icon.ico'
$pngPath = Join-Path $root 'src/icons/app-logo.png'
$frames = foreach ($size in 16, 24, 32, 48, 64, 128, 256) {
    $mark = New-Mark $size $orange
    $stream = [IO.MemoryStream]::new()
    try {
        $mark.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
        if ($size -eq 256) { [IO.File]::WriteAllBytes($pngPath, $stream.ToArray()) }
        [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
    } finally {
        $mark.Dispose()
        $stream.Dispose()
    }
}
# ICO directories support PNG frames and use zero to encode a 256 px dimension.
$writer = [IO.BinaryWriter]::new([IO.File]::Create($iconPath))
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
} finally {
    $writer.Dispose()
}

$muted = New-Mark 32 ([Drawing.ColorTranslator]::FromHtml('#A4ABB8'))
try { $muted.Save((Join-Path $root 'src/icons/tray-idle.png'), [Drawing.Imaging.ImageFormat]::Png) }
finally { $muted.Dispose() }

$splash = [Drawing.Bitmap]::new(440, 190, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [Drawing.Graphics]::FromImage($splash)
$white = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#F3F4F7'))
$quiet = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#BDC3CE'))
$title = [Drawing.Font]::new('Segoe UI', 22, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
$caption = [Drawing.Font]::new('Segoe UI', 15, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
try {
    $graphics.Clear([Drawing.ColorTranslator]::FromHtml('#111317'))
    $graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $graphics.TranslateTransform(30, 40)
    Draw-Mark $graphics 56 $orange
    $graphics.ResetTransform()
    $graphics.DrawString('FTC Auto Switcher', $title, $white, 102, 49)
    $graphics.DrawString('Preparing the application files...', $caption, $quiet, 103, 84)
    $graphics.DrawLine([Drawing.Pens]::DimGray, 30, 134, 410, 134)
    $splash.Save((Join-Path $root 'assets/portable-loading.bmp'), [Drawing.Imaging.ImageFormat]::Bmp)
} finally {
    $caption.Dispose()
    $title.Dispose()
    $quiet.Dispose()
    $white.Dispose()
    $graphics.Dispose()
    $splash.Dispose()
}
