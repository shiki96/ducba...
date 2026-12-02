<#
.SYNOPSIS
  Watches a connected USB/PTP camera (via Windows WIA) or SD card DCIM folder
  and copies newly taken JPEG photos into DucBa Snap's data/incoming hot folder.
#>
param(
  [string]$IncomingDir = (Join-Path $PSScriptRoot "..\data\incoming"),
  [int]$PollSeconds = 2
)

New-Item -ItemType Directory -Force -Path $IncomingDir | Out-Null
$seen = @{}

Write-Host "=== DucBa Snap · Windows USB/WIA Camera Tether ===" -ForegroundColor Cyan
Write-Host "Hot folder: $IncomingDir"
Write-Host "Hay cam cap USB tu may anh vao may tinh (che do PTP/MTP). Nhan Ctrl+C de dung."

$wia = New-Object -ComObject WIA.DeviceManager

while ($true) {
  try {
    foreach ($devInfo in $wia.DeviceInfos) {
      if ($devInfo.Type -ne 2) { continue } # 2 = Camera device
      $device = $devInfo.Connect()
      foreach ($item in $device.Items) {
        $name = $item.Properties("Item Name").Value
        if (-not $name) { continue }
        $key = "$($devInfo.DeviceID):$name"
        if ($seen.ContainsKey($key)) { continue }

        $isImage = $name -match '\.(jpg|jpeg|png)$'
        if (-not $isImage) {
          $seen[$key] = $true
          continue
        }

        $seen[$key] = $true
        $destPath = Join-Path $IncomingDir ("{0}_{1}" -f ([DateTimeOffset]::Now.ToUnixTimeMilliseconds()), $name)
        $imgFile = $item.Transfer("{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}") # JPEG format
        $imgFile.SaveFile($destPath)
        Write-Host ("[USB-WIA] Da lay anh: {0}" -f $name) -ForegroundColor Green
      }
    }
  } catch {
    # Ignore transient USB busy states
  }
  Start-Sleep -Seconds $PollSeconds
}
