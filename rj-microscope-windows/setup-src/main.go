package main

import (
	_ "embed"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

//go:embed RJ-Microscope-Camera.exe
var appExe []byte

//go:embed resources.neu
var resources []byte

//go:embed README-HINDI.txt
var readme []byte

//go:embed app.ico
var icon []byte

func msgBox(title, text string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	proc := user32.NewProc("MessageBoxW")
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(text)
	proc.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x40)
}

func main() {
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		home, _ := os.UserHomeDir()
		local = filepath.Join(home, "AppData", "Local")
	}
	dir := filepath.Join(local, "RJ Microscope Camera")
	if err := os.MkdirAll(dir, 0755); err != nil {
		msgBox("RJ Microscope Camera", "Install nahi ho paya: "+err.Error())
		return
	}
	files := map[string][]byte{
		"RJ-Microscope-Camera.exe": appExe,
		"resources.neu":            resources,
		"README-HINDI.txt":         readme,
		"app.ico":                  icon,
	}
	for name, data := range files {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0644); err != nil {
			msgBox("RJ Microscope Camera", "Install nahi ho paya: "+err.Error())
			return
		}
	}
	exe := filepath.Join(dir, "RJ-Microscope-Camera.exe")
	ico := filepath.Join(dir, "app.ico")
	// Desktop + Start Menu shortcut with logo
	ps := fmt.Sprintf(`
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$s = $ws.CreateShortcut("$desktop\RJ Microscope Camera.lnk")
$s.TargetPath = '%s'; $s.WorkingDirectory = '%s'; $s.IconLocation = '%s'; $s.Description = 'RJ Microscope Camera - RJ Mobile Repairing'; $s.Save()
$start = [Environment]::GetFolderPath('Programs')
$s2 = $ws.CreateShortcut("$start\RJ Microscope Camera.lnk")
$s2.TargetPath = '%s'; $s2.WorkingDirectory = '%s'; $s2.IconLocation = '%s'; $s2.Save()
`, exe, dir, ico, exe, dir, ico)
	cmd := exec.Command("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Run()
	msgBox("RJ Microscope Camera", "Install ho gaya!\n\nDesktop par 'RJ Microscope Camera' ka logo shortcut ban gaya hai.\nDouble-click karke app chalaiye.")
	// Launch app now
	c := exec.Command(exe)
	c.Dir = dir
	_ = c.Start()
}
