# Tag Studio

Change the image on a StarTag MS01 from your browser. No app, account, backend, or build step is required by the site. Images are processed locally and sent directly to the selected tag over Bluetooth.

> **AI-generated code:** This project was built with an AI coding agent. I haven’t personally reviewed the code. It has been tested on my StarTag MS01, but use it at your own risk.

## Use

1. Open the site in a browser that supports Web Bluetooth.
2. Choose a PNG, JPG, or WebP image, or use the sample.
3. Adjust the framing, rotation, brightness, contrast, and optional photo texture.
4. Click **Choose tag & send image**, press the tag's button once, and select **MS01** in the Bluetooth picker.
5. Keep the tag nearby until the transfer finishes, then allow a moment for its screen to refresh.

The preview shows the 200×200 four-color image that will be sent. **Save preview** downloads it as a PNG.

If the tag does not appear, wake it again and reopen the picker. Close other apps connected to the tag. Transfers are not retried automatically; after an interruption, wake the tag and try again. Local transfer diagnostics can be saved for troubleshooting and are not uploaded to a server.

## Compatibility

- Target: StarTag MS01, 1.54-inch 200×200 BWRY display, Bluetooth name `MS01`.
- Tested with firmware 1.0.2. Other models may use different protocols and are not supported.
- The physical tests used a tag previously configured through InkCute. Factory-fresh image setup without the vendor app has not been verified. This tool changes images; it does not implement vendor initial binding or set up Find My / Find Hub tracking.
- Supported browsers: Web Bluetooth-capable Chrome/Edge on supported desktop and Android platforms. Not Safari, Firefox, or standard iOS browsers. HTTPS or localhost required. OS and managed-browser restrictions may apply.
- No firmware flashing, factory reset, tracking-account change, or Find My / Find Hub access is performed. This changes only the image. The tool stops on unexpected acknowledgments, but use it only with your own supported hardware.

## Privacy and attribution

All resizing, color conversion, and compression happen locally in this page. The resulting image is sent directly to the selected tag over Bluetooth. This site has no analytics, third-party fonts, remote scripts, image-upload endpoint, or account system. Your hosting provider can still receive normal page-request information.

Nothing is saved to browser storage. Reloading clears the editor. “Save preview” downloads a local PNG. Remember that anyone holding your tag can see its image—avoid sensitive information.

The XTE codec is adapted from the MIT-licensed [hass-ble-esl](https://github.com/eigger/hass-ble-esl) project. Keep `THIRD_PARTY_NOTICES.txt` with the site. This is an independent tool, not affiliated with StarTag or InkCute.
