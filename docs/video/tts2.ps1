Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $voice.SelectVoice("Microsoft Zira Desktop") } catch {}
$voice.Rate = 0
$voice.SetOutputToWaveFile((Resolve-Path "docs\video\narration").Path + "\02a.wav")
$voice.Speak("Signing in takes one click, or the classic way, with your own credentials.")
$voice.SetOutputToDefaultAudioDevice()
$voice.SetOutputToWaveFile((Resolve-Path "docs\video\narration").Path + "\02b.wav")
$voice.Speak("Type your email and password, and you are in.")
$voice.SetOutputToDefaultAudioDevice()
$voice.Dispose()
Write-Host "done"
