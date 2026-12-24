//go:build windows

package collect

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"time"

	"github.com/go-ole/go-ole"
	"github.com/go-ole/go-ole/oleutil"
	"github.com/yusufpapurcu/wmi"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

// Windows is read only through the registry, WMI and the Windows Update Agent interface. No command line tools are started.

const hklm = registry.LOCAL_MACHINE

func open(k registry.Key, path string) (registry.Key, error) {
	return registry.OpenKey(k, path, registry.READ|registry.WOW64_64KEY)
}
func text(k registry.Key, n string) string {
	s, _, _ := k.GetStringValue(n)
	return strings.TrimSpace(s)
}
func machineID() (string, error) {
	k, err := open(hklm, `SOFTWARE\Microsoft\Cryptography`)
	if err != nil {
		return "", err
	}
	defer k.Close()
	if s := text(k, "MachineGuid"); s != "" {
		return s, nil
	}
	return "", errors.New("MachineGuid is missing")
}

func platform(ctx context.Context, i *inventory.Inventory) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	i.OS.Platform = "windows"
	if k, err := open(hklm, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`); err == nil {
		defer k.Close()
		v := windows.RtlGetVersion()
		ubr, _, _ := k.GetIntegerValue("UBR")
		i.OS.Server = v.ProductType != 1 // 1 is a workstation
		i.OS.Name, i.OS.Version = text(k, "ProductName"), text(k, "DisplayVersion")
		if !i.OS.Server && v.BuildNumber >= 22000 { // The registry still says Windows 10 on Windows 11.
			i.OS.Name = strings.Replace(i.OS.Name, "Windows 10", "Windows 11", 1)
		}
		i.OS.Build = fmt.Sprintf("%d.%d.%d.%d", v.MajorVersion, v.MinorVersion, v.BuildNumber, ubr)
	} else {
		i.Note("Windows version", err)
	}
	boot := time.Now().Add(-time.Duration(windows.DurationSinceBoot())).UTC().Truncate(time.Minute)
	i.LastRestartAt = &boot
	p := pendingRestart()
	i.PendingRestart = &p
	i.Software = installed()
	hardware(i)
	posture(i)
	updates(ctx, i)
}

func installed() []inventory.Software {
	out := []inventory.Software{}
	add := func(root registry.Key, path, arch string) {
		k, err := open(root, path)
		if err != nil {
			return
		}
		defer k.Close()
		names, _ := k.ReadSubKeyNames(-1)
		for _, n := range names {
			s, err := open(k, n)
			if err != nil {
				continue
			}
			system, _, _ := s.GetIntegerValue("SystemComponent")
			if name, ver := text(s, "DisplayName"), text(s, "DisplayVersion"); name != "" && ver != "" && system != 1 && text(s, "ParentKeyName") == "" {
				out = append(out, inventory.Software{Name: name, Version: ver, Publisher: text(s, "Publisher"), Source: "registry", Arch: arch, InstalledOn: registryDate(text(s, "InstallDate"))})
			}
			s.Close()
		}
	}
	const u = `Microsoft\Windows\CurrentVersion\Uninstall`
	add(hklm, `SOFTWARE\`+u, runtime.GOARCH)
	add(hklm, `SOFTWARE\WOW6432Node\`+u, "386")
	// Applications installed for one person. Only profiles that are signed in are visible, and the person's name is not sent.
	if sids, err := registry.USERS.ReadSubKeyNames(-1); err == nil {
		for _, sid := range sids {
			if strings.HasPrefix(sid, "S-1-5-21-") && !strings.HasSuffix(sid, "_Classes") {
				add(registry.USERS, sid+`\SOFTWARE\`+u, runtime.GOARCH)
			}
		}
	}
	return out
}
func pendingRestart() bool {
	for _, p := range []string{`SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending`, `SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired`} {
		if k, err := open(hklm, p); err == nil {
			k.Close()
			return true
		}
	}
	return false
}

type win32ComputerSystem struct {
	Manufacturer, Model string
	TotalPhysicalMemory uint64
}
type win32BIOS struct{ SerialNumber string }
type win32Processor struct{ Name string }
type win32QuickFixEngineering struct{ HotFixID, Description, InstalledOn string }

func hardware(i *inventory.Inventory) {
	var c []win32ComputerSystem
	if err := wmi.Query("SELECT Manufacturer, Model, TotalPhysicalMemory FROM Win32_ComputerSystem", &c); err == nil && len(c) > 0 {
		i.Hardware.Manufacturer, i.Hardware.Model, i.Hardware.MemoryMB = strings.TrimSpace(c[0].Manufacturer), strings.TrimSpace(c[0].Model), int64(c[0].TotalPhysicalMemory/1048576)
	} else {
		i.Note("Computer details", err)
	}
	var b []win32BIOS
	if err := wmi.Query("SELECT SerialNumber FROM Win32_BIOS", &b); err == nil && len(b) > 0 {
		i.Hardware.Serial = strings.TrimSpace(b[0].SerialNumber)
	}
	var p []win32Processor
	if err := wmi.Query("SELECT Name FROM Win32_Processor", &p); err == nil && len(p) > 0 {
		i.Hardware.CPU = strings.TrimSpace(p[0].Name)
	}
	root, _ := windows.GetSystemWindowsDirectory()
	if len(root) >= 2 {
		var total uint64
		if d, err := windows.UTF16PtrFromString(root[:2] + `\`); err == nil && windows.GetDiskFreeSpaceEx(d, nil, &total, nil) == nil {
			i.Hardware.DiskGB = int64(total / 1e9)
		}
	}
}

type win32EncryptableVolume struct {
	DriveLetter      string
	ProtectionStatus uint32
}
type antiVirusProduct struct {
	DisplayName  string
	ProductState uint32
}
type msftMpComputerStatus struct {
	AntivirusEnabled, RealTimeProtectionEnabled bool
	AntivirusSignatureAge                       uint32
}

func posture(i *inventory.Inventory) {
	root, _ := windows.GetSystemWindowsDirectory()
	drive := "C:"
	if len(root) >= 2 {
		drive = root[:2]
	}
	i.Posture.DiskEncryption = bitlocker(drive)
	// Windows applies the policy setting when there is one, otherwise the local setting.
	off, seen := []string{}, 0
	for _, p := range []struct{ key, name string }{{"DomainProfile", "domain"}, {"StandardProfile", "private"}, {"PublicProfile", "public"}} {
		for _, base := range []string{`SOFTWARE\Policies\Microsoft\WindowsFirewall\`, `SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\`} {
			k, err := open(hklm, base+p.key)
			if err != nil {
				continue
			}
			v, _, err := k.GetIntegerValue("EnableFirewall")
			k.Close()
			if err == nil {
				seen++
				if v == 0 {
					off = append(off, p.name)
				}
				break
			}
		}
	}
	switch {
	case seen < 3:
		i.Posture.Firewall = inventory.Unknown("The firewall settings could not all be read.")
	case len(off) == 0:
		i.Posture.Firewall = inventory.Control{State: "on", Detail: "On for domain, private and public networks."}
	case len(off) == 3:
		i.Posture.Firewall = inventory.Control{State: "off", Detail: "Off for every network type."}
	default:
		i.Posture.Firewall = inventory.Control{State: "partial", Detail: "Off for " + strings.Join(off, " and ") + " networks."}
	}
	i.Posture.Antivirus = malwareProtection()
	if k, err := open(hklm, `SYSTEM\CurrentControlSet\Control\SecureBoot\State`); err == nil {
		v, _, err := k.GetIntegerValue("UEFISecureBootEnabled")
		k.Close()
		if err == nil {
			i.Posture.SecureBoot = inventory.OnOff(v == 1, "Secure Boot is on.", "Secure Boot is off.")
		}
	} else {
		i.Posture.SecureBoot = inventory.Control{State: "unsupported", Detail: "This computer does not report Secure Boot."}
	}
}

// bitlocker asks the Windows shell first, because the BitLocker WMI class needs administrator rights that the service does not have.
func bitlocker(drive string) inventory.Control {
	if v, err := shellProtection(drive); err == nil {
		switch v {
		case 1, 3, 5:
			if v == 5 {
				return inventory.Control{State: "partial", Detail: "BitLocker is suspended on " + drive}
			}
			if v == 3 {
				return inventory.Control{State: "partial", Detail: "BitLocker is still encrypting " + drive}
			}
			return inventory.Control{State: "on", Detail: "BitLocker protects " + drive}
		case 2, 4:
			return inventory.Control{State: "off", Detail: "BitLocker is off on " + drive}
		}
	}
	var v []win32EncryptableVolume
	if err := wmi.QueryNamespace("SELECT DriveLetter, ProtectionStatus FROM Win32_EncryptableVolume", &v, `root\CIMV2\Security\MicrosoftVolumeEncryption`); err == nil {
		for _, x := range v {
			if strings.EqualFold(x.DriveLetter, drive) && x.ProtectionStatus < 2 {
				return inventory.OnOff(x.ProtectionStatus == 1, "BitLocker protects "+drive, "BitLocker is off on "+drive)
			}
		}
	}
	return inventory.Unknown("Windows did not report BitLocker status to the agent's limited account.")
}

func malwareProtection() inventory.Control {
	var a []antiVirusProduct
	if err := wmi.QueryNamespace("SELECT displayName, productState FROM AntiVirusProduct", &a, `root\SecurityCenter2`); err == nil && len(a) > 0 {
		best := inventory.Control{State: "off", Detail: "No registered product is switched on."}
		for _, p := range a {
			if on, current := antivirusState(p.ProductState); on && current {
				return inventory.Control{State: "on", Detail: p.DisplayName + " is on and up to date."}
			} else if on {
				best = inventory.Control{State: "partial", Detail: p.DisplayName + " is on but its definitions are out of date."}
			}
		}
		return best
	}
	// Windows Server has no Security Center, so ask Defender itself.
	var d []msftMpComputerStatus
	if err := wmi.QueryNamespace("SELECT AntivirusEnabled, RealTimeProtectionEnabled, AntivirusSignatureAge FROM MSFT_MpComputerStatus", &d, `root\Microsoft\Windows\Defender`); err == nil && len(d) > 0 {
		switch s := d[0]; {
		case s.AntivirusEnabled && s.RealTimeProtectionEnabled && s.AntivirusSignatureAge <= 7:
			return inventory.Control{State: "on", Detail: "Microsoft Defender is on and up to date."}
		case s.AntivirusEnabled:
			return inventory.Control{State: "partial", Detail: "Microsoft Defender is installed, but real-time protection is off or its definitions are old."}
		default:
			return inventory.Control{State: "off", Detail: "Microsoft Defender is off."}
		}
	}
	return inventory.Unknown("Windows did not report any protection product.")
}

func com(f func() error) error {
	if err := ole.CoInitializeEx(0, ole.COINIT_APARTMENTTHREADED); err != nil {
		var e *ole.OleError
		if !errors.As(err, &e) || e.Code() != 1 { // 1 means already initialised
			return err
		}
	}
	defer ole.CoUninitialize()
	return f()
}

// winError keeps the Windows error number, which the COM library leaves out when Windows gives no description.
type winError uint32

func (e winError) Error() string { return fmt.Sprintf("Windows error 0x%08X", uint32(e)) }
func explain(err error) error {
	var e *ole.OleError
	if errors.As(err, &e) {
		if x, ok := e.SubError().(ole.EXCEPINFO); ok && x.SCODE() != 0 {
			return winError(x.SCODE())
		}
		return winError(uint32(e.Code()))
	}
	return err
}
func isDenied(err error) bool {
	var e winError
	return errors.As(err, &e) && e == 0x80070005
}
func create(name string) (*ole.IDispatch, error) {
	u, err := oleutil.CreateObject(name)
	if err != nil {
		return nil, err
	}
	defer u.Release()
	return u.QueryInterface(ole.IID_IDispatch)
}
func child(d *ole.IDispatch, call bool, name string, a ...any) (*ole.IDispatch, error) {
	var v *ole.VARIANT
	var err error
	if call {
		v, err = oleutil.CallMethod(d, name, a...)
	} else {
		v, err = oleutil.GetProperty(d, name, a...)
	}
	if err != nil {
		return nil, err
	}
	if r := v.ToIDispatch(); r != nil {
		return r, nil
	}
	return nil, fmt.Errorf("%s returned nothing", name)
}
func value(d *ole.IDispatch, name string) any {
	v, err := oleutil.GetProperty(d, name)
	if err != nil {
		return nil
	}
	defer v.Clear()
	return v.Value()
}

func shellProtection(drive string) (n int, err error) {
	err = com(func() error {
		sh, err := create("Shell.Application")
		if err != nil {
			return err
		}
		defer sh.Release()
		ns, err := child(sh, true, "NameSpace", drive)
		if err != nil {
			return err
		}
		defer ns.Release()
		self, err := child(ns, false, "Self")
		if err != nil {
			return err
		}
		defer self.Release()
		v, err := oleutil.CallMethod(self, "ExtendedProperty", "System.Volume.BitLockerProtection")
		if err != nil {
			return err
		}
		defer v.Clear()
		switch x := v.Value().(type) {
		case int32:
			n = int(x)
		case int64:
			n = int(x)
		case uint32:
			n = int(x)
		default:
			return errors.New("not reported")
		}
		return nil
	})
	return
}

func updates(ctx context.Context, i *inventory.Inventory) {
	seen := map[string]bool{}
	var q []win32QuickFixEngineering
	i.Note("Installed updates", wmi.Query("SELECT HotFixID, Description, InstalledOn FROM Win32_QuickFixEngineering", &q))
	for _, h := range q {
		if !strings.HasPrefix(h.HotFixID, "KB") || seen[h.HotFixID] {
			continue
		}
		seen[h.HotFixID] = true
		day := ""
		if t, err := time.Parse("1/2/2006", h.InstalledOn); err == nil {
			day = t.Format(time.DateOnly)
		}
		i.InstalledUpdates = append(i.InstalledUpdates, inventory.Update{Key: "kb:" + h.HotFixID, Title: strings.TrimSpace(h.Description + " " + h.HotFixID), KB: h.HotFixID, Security: strings.Contains(h.Description, "Security"), InstalledOn: day})
	}
	found, err := searchUpdates()
	detail := "From the Windows Update service on this computer."
	if isDenied(err) { // Windows only answers administrators, so the separate update check service asks and leaves the answer in the registry.
		found, detail, err = savedCheck(ctx)
	}
	i.MissingUpdates = append(i.MissingUpdates, found...)
	i.UpdateScan = inventory.Scan{OK: err == nil, Detail: detail}
	if err != nil {
		i.UpdateScan.Detail = "Windows Update could not complete the check."
		i.Note("Update check", err)
	}
}

// searchUpdates asks the computer's own update service, so policies set by the organisation (such as WSUS) are respected. Nothing is downloaded or installed.
func searchUpdates() ([]inventory.Update, error) {
	out := []inventory.Update{}
	err := com(func() error {
		s, err := create("Microsoft.Update.Session")
		if err != nil {
			return err
		}
		defer s.Release()
		_, _ = oleutil.PutProperty(s, "ClientApplicationID", "SentinelPatch Agent")
		sr, err := child(s, true, "CreateUpdateSearcher")
		if err != nil {
			return err
		}
		defer sr.Release()
		res, err := child(sr, true, "Search", "IsInstalled=0 and IsHidden=0 and Type='Software'")
		if err != nil {
			return err
		}
		defer res.Release()
		list, err := child(res, false, "Updates")
		if err != nil {
			return err
		}
		defer list.Release()
		n, _ := value(list, "Count").(int32)
		for x := int32(0); x < n && x < 2000; x++ {
			u, err := child(list, false, "Item", x)
			if err != nil {
				return err
			}
			out = append(out, readUpdate(u))
			u.Release()
		}
		return nil
	})
	if err != nil {
		return nil, explain(err)
	}
	return out, nil
}
func list(u *ole.IDispatch, name string, each func(any)) {
	c, err := child(u, false, name)
	if err != nil {
		return
	}
	defer c.Release()
	n, _ := value(c, "Count").(int32)
	for x := int32(0); x < n; x++ {
		v, err := oleutil.GetProperty(c, "Item", x)
		if err == nil {
			if d := v.ToIDispatch(); d != nil {
				each(value(d, "CategoryID"))
			} else {
				each(v.Value())
			}
			v.Clear()
		}
	}
}

const securityUpdates, criticalUpdates, definitionUpdates = "0fa1201d-4330-4fa8-8ae9-b877473b6441", "e6cf1350-c01b-414d-a61f-263d14d133b4", "e0789628-ce08-4437-be74-2495b842f43b"

func readUpdate(u *ole.IDispatch) inventory.Update {
	o := inventory.Update{}
	o.Title, _ = value(u, "Title").(string)
	o.Severity, _ = value(u, "MsrcSeverity").(string)
	if t, ok := value(u, "LastDeploymentChangeTime").(time.Time); ok {
		o.ReleasedOn = t.Format(time.DateOnly)
	}
	list(u, "KBArticleIDs", func(v any) {
		if s, ok := v.(string); ok && o.KB == "" {
			o.KB = "KB" + strings.TrimPrefix(s, "KB")
		}
	})
	list(u, "CveIDs", func(v any) {
		if s, ok := v.(string); ok && strings.HasPrefix(s, "CVE-") {
			o.CVEs = append(o.CVEs, s)
		}
	})
	o.Security = o.Severity != "" || len(o.CVEs) > 0
	list(u, "Categories", func(v any) {
		if s, ok := v.(string); ok && (strings.EqualFold(s, securityUpdates) || strings.EqualFold(s, criticalUpdates) || strings.EqualFold(s, definitionUpdates)) {
			o.Security = true
		}
	})
	if id, err := child(u, false, "Identity"); err == nil {
		s, _ := value(id, "UpdateID").(string)
		o.Key = "wua:" + s
		id.Release()
	}
	if o.Key == "" || o.Key == "wua:" {
		o.Key = "title:" + o.Title
		if len(o.Key) > 190 {
			o.Key = o.Key[:190]
		}
	}
	return o
}
