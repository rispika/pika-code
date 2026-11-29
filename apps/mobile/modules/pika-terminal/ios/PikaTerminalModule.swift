import ExpoModulesCore

public class PikaTerminalModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PikaTerminalSurface")

    // Bumped when native hardware-keyboard handling changes; surfaced in the JS debug
    // logs so a stale native binary is distinguishable from a broken key pipeline.
    Constants([
      "hardwareKeyRevision": 4,
      "outputRevision": 1,
    ])

    View(PikaTerminalView.self) {
      AsyncFunction("writeOutput") { (view: PikaTerminalView, data: String, reset: Bool) in
        view.writeOutput(data, reset: reset)
      }

      AsyncFunction("resetInput") { (view: PikaTerminalView) in
        view.resetInputField()
      }

      Prop("terminalKey") { (view: PikaTerminalView, terminalKey: String) in
        view.terminalKey = terminalKey
      }

      Prop("initialBuffer") { (view: PikaTerminalView, initialBuffer: String) in
        view.initialBuffer = initialBuffer
      }

      Prop("fontSize") { (view: PikaTerminalView, fontSize: Double) in
        view.fontSize = CGFloat(fontSize)
      }

      Prop("fontFamily") { (view: PikaTerminalView, fontFamily: String) in
        view.fontFamily = fontFamily
      }

      Prop("focusRequest") { (view: PikaTerminalView, focusRequest: Double) in
        view.focusRequest = focusRequest
      }

      Prop("readOnly") { (view: PikaTerminalView, readOnly: Bool) in
        view.readOnly = readOnly
      }

      Prop("autoFocus") { (view: PikaTerminalView, autoFocus: Bool) in
        view.autoFocus = autoFocus
      }

      Prop("appearanceScheme") { (view: PikaTerminalView, appearanceScheme: String) in
        view.appearanceScheme = appearanceScheme
      }

      Prop("themeConfig") { (view: PikaTerminalView, themeConfig: String) in
        view.themeConfig = themeConfig
      }

      Prop("backgroundColor") { (view: PikaTerminalView, backgroundColor: String) in
        view.backgroundColorHex = backgroundColor
      }

      Prop("foregroundColor") { (view: PikaTerminalView, foregroundColor: String) in
        view.foregroundColorHex = foregroundColor
      }

      Prop("mutedForegroundColor") { (view: PikaTerminalView, mutedForegroundColor: String) in
        view.mutedForegroundColorHex = mutedForegroundColor
      }

      Prop("captureRequest") { (view: PikaTerminalView, request: Double) in
        view.captureRequest = request
      }

      Prop("sharedGrid") { (view: PikaTerminalView, sharedGrid: [Int]) in
        view.sharedGrid = sharedGrid
      }
      Events("onInput", "onResize", "onCapture", "onPaste")

      OnViewDidUpdateProps { (view: PikaTerminalView) in
        view.applyPendingBuffer()
      }
    }
  }
}
