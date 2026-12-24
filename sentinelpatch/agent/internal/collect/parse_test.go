package collect

import "testing"

func TestParsers(t *testing.T) {
	d := parseDpkg("ii \topenssl\t3.0.13-0ubuntu3\tUbuntu Developers <x@example.com>\tamd64\nrc \told\t1\tx\tamd64\nbroken\n")
	if len(d) != 1 || d[0].Name != "openssl" || d[0].Source != "dpkg" || d[0].Publisher != "Ubuntu Developers" {
		t.Fatal(d)
	}
	a := parseApt("Inst openssl [3.0.13-0ubuntu3] (3.0.13-0ubuntu3.4 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\nInst vim [2:9.1] (2:9.2 Ubuntu:24.04/noble-updates [amd64])\nInst newdep (1.0 Ubuntu:24.04/noble [amd64])\nConf openssl (3 x [amd64])\n")
	if len(a) != 2 || !a[0].Security || a[1].Security || a[0].Title != "openssl 3.0.13-0ubuntu3 to 3.0.13-0ubuntu3.4" {
		t.Fatal(a)
	}
	n := parseDnf("RHSA-2024:1 Important/Sec. openssl-3.0-1.x86_64\nRHSA-2024:1 Important/Sec. openssl-3.0-1.x86_64\nLast metadata expiration check: today\n")
	if len(n) != 1 || n[0].Severity != "Important" {
		t.Fatal(n)
	}
	m := parseSoftwareUpdate("Software Update found the following new or updated software:\n* Label: macOS Sonoma 14.6.1-23G93\n\tTitle: macOS Sonoma 14.6.1, Version: 14.6.1, Size: 1KiB, Recommended: YES, Action: restart,\n")
	if len(m) != 1 || !m[0].Security {
		t.Fatal(m)
	}
	if on, cur := antivirusState(397568); !on || !cur { // 0x061100, Defender on and current
		t.Fatal("Defender on")
	}
	if on, cur := antivirusState(397584); !on || cur {
		t.Fatal("out of date")
	}
	if on, _ := antivirusState(393472); on {
		t.Fatal("off")
	}
	if registryDate("20240611") != "2024-06-11" || registryDate("20241399") != "" || registryDate("x") != "" {
		t.Fatal("dates")
	}
	if h, err := MachineHash(); err == nil && len(h) != 64 {
		t.Fatal(h)
	}
}
