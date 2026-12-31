# Assembles the Tarnfield demo video: screenshots + TTS narration -> MP4.
$ErrorActionPreference = "Continue"
$ff = "C:\Users\Krithi\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe"
$fp = "C:\Users\Krithi\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffprobe.exe"
$root = (Resolve-Path ".").Path
$shots = "$root\docs\video\shots"
$nar = "$root\docs\video\narration"
$out = "$root\docs\video\tarnfield-demo.mp4"
New-Item -ItemType Directory -Force -Path "$root\docs\video\segments" | Out-Null

$scenes = @(
  @{ n = "01"; shot = "01-login.jpeg"; nar = "01.wav" },
  @{ n = "02"; shot = "23-typing-email-mid.jpeg"; nar = "t1a.wav" },
  @{ n = "03"; shot = "24-typing-password-mid.jpeg"; nar = "t1b.wav" },
  @{ n = "04"; shot = "25-signin-hover.jpeg"; nar = "t1c.wav" },
  @{ n = "05"; shot = "02-dashboard.jpeg"; nar = "02.wav" },
  @{ n = "06"; shot = "26-row-hover-click.jpeg"; nar = "t2.wav" },
  @{ n = "07"; shot = "03-harborline-overview.jpeg"; nar = "03.wav" },
  @{ n = "08"; shot = "28-assistant-editing.jpeg"; nar = "t3.wav" },
  @{ n = "09"; shot = "05-authority-implications.jpeg"; nar = "05.wav" },
  @{ n = "10"; shot = "07-broker-draft.jpeg"; nar = "07.wav" },
  @{ n = "11"; shot = "09-pdf-viewer.jpeg"; nar = "09.wav" },
  @{ n = "12"; shot = "10-greencycle-appetite.jpeg"; nar = "10.wav" },
  @{ n = "13"; shot = "11-meridian-cuo.jpeg"; nar = "11.wav" },
  @{ n = "14"; shot = "12-clearview-injection.jpeg"; nar = "12.wav" },
  @{ n = "15"; shot = "14-assistant-refusal.jpeg"; nar = "14.wav" },
  @{ n = "16"; shot = "19-terminal-403.jpeg"; nar = "19.wav" },
  @{ n = "17"; shot = "30-rationale-typing.jpeg"; nar = "t4.wav" },
  @{ n = "18"; shot = "16-decision-recorded.jpeg"; nar = "16.wav" },
  @{ n = "19"; shot = "17-audit-trail.jpeg"; nar = "17.wav" },
  @{ n = "20"; shot = "18-metrics.jpeg"; nar = "18.wav" },
  @{ n = "21"; shot = "01-login.jpeg"; nar = "20.wav" }
)

$listFile = "$root\docs\video\segments\concat.txt"
Remove-Item $listFile -ErrorAction SilentlyContinue

foreach ($s in $scenes) {
  $shotPath = Join-Path $shots $s.shot
  $narPath = Join-Path $nar $s.nar
  $seg = "$root\docs\video\segments\seg-$($s.n).mp4"
  if (-not (Test-Path $narPath)) { Write-Host ("missing narration " + $s.nar); continue }
  $probe = & $fp -v error -show_entries format=duration -of "csv=p=0" $narPath
  $dur = [double]($probe | Select-Object -First 1)
  if ($dur -le 0) { Write-Host ("no duration for " + $s.nar); continue }
  $dur = $dur + 0.8
  $t = $dur.ToString("0.00", [System.Globalization.CultureInfo]::InvariantCulture)
  $filter = "[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black,fps=24,format=yuv420p[v]"
  & $ff -y -hide_banner -loglevel error -loop 1 -i $shotPath -i $narPath -c:v libx264 -tune stillimage -c:a aac -b:a 160k -pix_fmt yuv420p -shortest -filter_complex $filter -map "[v]" -map 1:a -t $t $seg
  if (Test-Path $seg) {
    Write-Host ("segment " + $s.n + ": " + $t + " s")
    Add-Content $listFile ("file '" + $seg + "'")
  }
}

& $ff -y -hide_banner -loglevel error -f concat -safe 0 -i $listFile -c copy $out
if (Test-Path $out) {
  Write-Host ("done: " + $out + " (" + [Math]::Round((Get-Item $out).Length / 1MB, 1) + " MB)")
}
