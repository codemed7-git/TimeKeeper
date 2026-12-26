"""Open the local TimeKeeper UI, reusing a browser tab on Windows."""

import ctypes
import os
import subprocess
import webbrowser
from http.client import HTTPConnection, HTTPException


def already_running(port: int) -> bool:
    connection = HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        connection.request("GET", "/api/timekeeper/status")
        response = connection.getresponse()
        return response.status == 200 and response.getheader("X-TimeKeeper") == "running"
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


# Keep browser data inside UI Automation. Only return a window handle.
_SELECT_TAB = r"""
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$tabCondition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::TabItem
)
$addressCondition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ClassNameProperty,
    'SmartboxEditField'
)
$scope = [System.Windows.Automation.TreeScope]::Descendants
$desktop = [System.Windows.Automation.AutomationElement]::RootElement
$port = $env:TIMEKEEPER_PORT
$label = "TimeKeeper [$port]"
$addressPattern = "^(?:http://)?(?:127\.0\.0\.1|localhost):$port(?:/|$)"
$found = 0
foreach ($attempt in 1..3) {
    $windows = $desktop.FindAll(
        [System.Windows.Automation.TreeScope]::Children,
        [System.Windows.Automation.Condition]::TrueCondition
    )
    foreach ($window in $windows) {
        $class = $window.Current.ClassName
        if ($class -notin 'Chrome_Yandex_WidgetWin_1', 'Chrome_WidgetWin_1', 'MozillaWindowClass') { continue }
        $handle = $window.Current.NativeWindowHandle
        if ($class -eq 'Chrome_Yandex_WidgetWin_1') {
            try {
                $address = $window.FindFirst($scope, $addressCondition)
                $value = $address.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                if ($value.Current.Value -match $addressPattern) {
                    Write-Output $handle
                    exit 0
                }
            } catch {}
        }
        try { $tabs = $window.FindAll($scope, $tabCondition) } catch { continue }
        foreach ($tab in $tabs) {
            try {
                if (!$tab.Current.Name.Contains($label)) { continue }
                $found = $handle
                $selection = $tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                if (!$selection.Current.IsSelected) { $selection.Select() }
                Write-Output $handle
                exit 0
            } catch { continue }
        }
    }
    if ($attempt -lt 3) { Start-Sleep -Milliseconds 350 }
}
if ($found) {
    Write-Output $found
    exit 0
}
exit 1
"""


def focus_tab(port: int) -> bool:
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", _SELECT_TAB],
            env={**os.environ, "TIMEKEEPER_PORT": str(port)},
            creationflags=subprocess.CREATE_NO_WINDOW,
            capture_output=True,
            timeout=10,
        )
        if result.returncode:
            return False
        handle = ctypes.c_void_p(int(result.stdout))
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False
    user32 = ctypes.windll.user32
    if user32.IsIconic(handle):
        user32.ShowWindow(handle, 9)  # SW_RESTORE
    user32.SetForegroundWindow(handle)
    return True


def open_browser(port: int) -> None:
    if os.name == "nt" and focus_tab(port):
        return
    webbrowser.open(f"http://127.0.0.1:{port}/")
