# Third-party notices

The [PolyForm Noncommercial License 1.0.0](LICENSE) applies to the original PulseDeck software, including Network Check. Third-party materials retain their own terms. The project license grants no rights to third-party artwork, trademarks or external services.

## Autoblow devices and services

PulseDeck is an independent project. Product names identify compatible hardware. Autoblow and other product names, logos and trademarks belong to their respective owners. No endorsement or affiliation is implied.

The following product images come from [Autoblow](https://autoblow.com/). The same exclusion applies wherever these images appear in the app, documentation or screenshots.

| Bundled image | Original artwork |
| --- | --- |
| `src/ultra.webp` | [Autoblow AI Ultra](https://autoblow.com/assets/renders/ultra.webp) |
| `src/glide.webp` | [VacuGlide 2](https://autoblow.com/_astro/vacuglide_submenu_optimized.cxKdKLTc.webp) |
| `src/pump.webp` | [VacuPump](https://autoblow.com/_astro/vacupump_submenu_optimized.DB7FyzMJ.webp) |

Autoblow’s [terms of use](https://autoblow.com/terms/) cover its website content and online services. Attribution does not grant permission to redistribute the images. Consult the rights holder before reusing them. Access to the [device API](https://developers.autoblow.com/) is separate from the PulseDeck software license.

## Windows distribution

The full PulseDeck package includes the following notices beside the application. Keep the applicable license files with the components they cover.

| Component | Terms | File in the Windows package |
| --- | --- | --- |
| Electron | MIT | `LICENSE-electron.txt` |
| Chromium and components distributed with Electron | Various | `LICENSES.chromium.html` |
| React, React DOM and Scheduler | MIT | `LICENSE-react.txt`, `LICENSE-react-dom.txt`, `LICENSE-scheduler.txt` |
| Lucide React icons, including portions of Feather | ISC and MIT | `LICENSE-lucide-react.txt` |
| Inter and Manrope fonts via Fontsource | SIL Open Font License 1.1 | `LICENSE-inter.txt`, `LICENSE-manrope.txt` |

Network Check uses the separately installed Microsoft .NET 10 Desktop Runtime. The runtime remains subject to Microsoft's applicable license and third-party notices. A standalone Network Check build does not include the Electron app, its UI libraries or its product images.

For a source checkout, see `package-lock.json` for dependency versions and each installed package for its license. Build and test tools retain their own licenses.
