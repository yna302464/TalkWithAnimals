# 打包阿里云函数计算（FC）部署包：只放运行必需的文件，不含 .env
$root = $PSScriptRoot
$out = Join-Path $root "fc_code.zip"
$items = @("app.py", "knowledge_base.txt", "requirements.txt", "templates", "static")

foreach ($i in $items) {
    if (-not (Test-Path (Join-Path $root $i))) { Write-Output "缺少文件：$i"; exit 1 }
}
if (Test-Path $out) { Remove-Item $out -Force }

Compress-Archive -Path ($items | ForEach-Object { Join-Path $root $_ }) -DestinationPath $out -CompressionLevel Optimal

$size = [math]::Round((Get-Item $out).Length / 1KB, 1)
Write-Output "已生成：$out  ($size KB)"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::OpenRead($out).Entries |
    ForEach-Object { "  " + $_.FullName + "  " + [math]::Round($_.Length / 1KB, 1) + " KB" }
