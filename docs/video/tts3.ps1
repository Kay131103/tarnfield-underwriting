Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $voice.SelectVoice("Microsoft Zira Desktop") } catch {}
$voice.Rate = 0
$dir = (Resolve-Path "docs\video\narration").Path
$lines = @{
  "t1a" = "Signing in is one click, or the classic way, with your own credentials."
  "t1b" = "Type the email, type the password."
  "t1c" = "One click, and you are in."
  "t2" = "Clicking a submission opens its full workspace, with every document and every A I artifact."
  "t3" = "The assistant can correct extraction errors. The A I original is preserved in the audit trail."
  "t4" = "Mark types his decision rationale. It is required, and it becomes part of the audit trail."
}
foreach ($k in $lines.Keys) {
  $voice.SetOutputToWaveFile("$dir\$k.wav")
  $voice.Speak($lines[$k])
  $voice.SetOutputToDefaultAudioDevice()
  Write-Host "narrated $k"
}
$voice.Dispose()
