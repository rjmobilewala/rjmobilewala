# RJ AI Assistant - Windows Setup (Welcome / Install / Finish wizard)
# RJ Mobile Repairing. Koi admin permission nahi chahiye, sirf is user ke liye install hota hai.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'RJ AI Assistant'

$form = New-Object System.Windows.Forms.Form
$form.Text = 'RJ AI Assistant Setup'
$form.Size = New-Object System.Drawing.Size(560, 430)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(7, 22, 46)
try { $form.Icon = New-Object System.Drawing.Icon((Join-Path $src 'app.ico')) } catch { }

$title = New-Object System.Windows.Forms.Label
$title.Text = 'RJ AI Assistant'
$title.Font = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
$title.ForeColor = [System.Drawing.Color]::FromArgb(255, 214, 92)
$title.Location = New-Object System.Drawing.Point(30, 24)
$title.AutoSize = $true
$form.Controls.Add($title)

$body = New-Object System.Windows.Forms.Label
$body.Font = New-Object System.Drawing.Font('Segoe UI', 11)
$body.ForeColor = [System.Drawing.Color]::White
$body.Location = New-Object System.Drawing.Point(32, 86)
$body.Size = New-Object System.Drawing.Size(490, 190)
$body.Text = "Namaste bhai! Ye Setup aapke laptop me RJ AI Assistant install karega.`r`n`r`n" +
  "Boliye 'Hey RJ' - kaam shuru: repairing ke exact jawab, website kholna, " +
  "YouTube/Google search, note, caption aur har sawal.`r`n`r`n" +
  "Install ke baad Desktop par RJ logo wala shortcut ban jayega. " +
  "Voice ke liye Chrome sabse achha chalega."
$form.Controls.Add($body)

$autoStart = New-Object System.Windows.Forms.CheckBox
$autoStart.Text = 'Laptop chalu hote hi RJ AI Assistant khul jaye (Hey RJ sunne ke liye)'
$autoStart.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$autoStart.ForeColor = [System.Drawing.Color]::White
$autoStart.Location = New-Object System.Drawing.Point(32, 282)
$autoStart.AutoSize = $true
$form.Controls.Add($autoStart)

$bar = New-Object System.Windows.Forms.ProgressBar
$bar.Location = New-Object System.Drawing.Point(32, 318)
$bar.Size = New-Object System.Drawing.Size(490, 22)
$bar.Visible = $false
$form.Controls.Add($bar)

$btn = New-Object System.Windows.Forms.Button
$btn.Text = 'Next >  Install karo'
$btn.Font = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
$btn.BackColor = [System.Drawing.Color]::FromArgb(245, 185, 33)
$btn.ForeColor = [System.Drawing.Color]::FromArgb(7, 22, 46)
$btn.Location = New-Object System.Drawing.Point(330, 350)
$btn.Size = New-Object System.Drawing.Size(192, 40)
$form.Controls.Add($btn)

$script:stage = 0
$btn.Add_Click({
  if ($script:stage -eq 1) { $form.Close(); return }
  $btn.Enabled = $false
  $autoStart.Visible = $false
  $bar.Visible = $true
  try {
    $body.Text = 'Install ho raha hai, thoda intezaar kijiye...'
    $bar.Value = 15; $form.Refresh()
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item (Join-Path $src 'app') $dest -Recurse -Force
    Copy-Item (Join-Path $src 'launcher.ps1') $dest -Force
    Copy-Item (Join-Path $src 'server.ps1') $dest -Force
    Copy-Item (Join-Path $src 'app.ico') $dest -Force
    Copy-Item (Join-Path $src 'README-HINDI.txt') $dest -Force -ErrorAction SilentlyContinue
    $bar.Value = 55; $form.Refresh()
    $ws = New-Object -ComObject WScript.Shell
    $target = 'powershell.exe'
    $args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dest\launcher.ps1`""
    foreach ($lnk in @(
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'RJ AI Assistant.lnk'),
        (Join-Path ([Environment]::GetFolderPath('Programs')) 'RJ AI Assistant.lnk'))) {
      $s = $ws.CreateShortcut($lnk)
      $s.TargetPath = $target; $s.Arguments = $args
      $s.WorkingDirectory = $dest; $s.IconLocation = "$dest\app.ico"
      $s.Description = 'RJ AI Assistant - Hey RJ boliye'
      $s.Save()
    }
    if ($autoStart.Checked) {
      $s = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'RJ AI Assistant.lnk'))
      $s.TargetPath = $target; $s.Arguments = $args
      $s.WorkingDirectory = $dest; $s.IconLocation = "$dest\app.ico"; $s.Save()
    }
    $bar.Value = 100; $form.Refresh()
    $body.Text = "Install ho gaya!`r`n`r`nDesktop par 'RJ AI Assistant' ka RJ logo shortcut ban gaya hai.`r`n`r`n" +
      "Finish dabate hi app khulega. Pehli baar mic permission maange to Allow kijiye, " +
      "phir boliye: 'Hey RJ, website kholo'."
    $btn.Text = 'Finish - App kholo'
    $btn.Enabled = $true
    $script:stage = 1
  } catch {
    $body.Text = "Install nahi ho paya: $($_.Exception.Message)`r`n`r`nSetup dobara chalaiye."
    $btn.Text = 'Band karo'; $btn.Enabled = $true; $script:stage = 1
    $script:failed = $true
  }
})
$form.Add_FormClosed({
  if ($script:stage -eq 1 -and -not $script:failed) {
    Start-Process powershell -WindowStyle Hidden -ArgumentList @(
      '-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $dest 'launcher.ps1'))
  }
})
[void]$form.ShowDialog()
