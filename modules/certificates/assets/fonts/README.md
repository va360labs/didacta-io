# Tipografías del certificado

Las fuentes que `mod.certificates` embebe en los PDF (ver `src/fonts.ts`). Todas son de
terceros, con licencia **SIL Open Font License 1.1**, y van aquí **sin modificar**, tal
como las publica Google Fonts. El texto de cada licencia está en `licencias/`.

| Fichero                      | Familia          | Licencia                           | SHA-256                                                            |
| ---------------------------- | ---------------- | ---------------------------------- | ------------------------------------------------------------------ |
| `CrimsonText-Regular.ttf`    | Crimson Text     | `licencias/OFL-CrimsonText.txt`    | `48e6c5d5ad1d01599d374ecb817e15890d1feb3b8a3a88e527d44c90389e1f06` |
| `CrimsonText-Bold.ttf`       | Crimson Text     | `licencias/OFL-CrimsonText.txt`    | `a3a0765fc5e8d0b49b540a23aefe0184887dd79f06a0bdf4db7035cea6befa93` |
| `DMSerifDisplay-Regular.ttf` | DM Serif Display | `licencias/OFL-DMSerifDisplay.txt` | `8cc3643535edf039aa5d95440a8542735e9197e4f4b8d9303e980fefbf5ab616` |
| `Poppins-Regular.ttf`        | Poppins          | `licencias/OFL-Poppins.txt`        | `7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba` |
| `Poppins-Bold.ttf`           | Poppins          | `licencias/OFL-Poppins.txt`        | `983676516167748b74de6f4771fb384c664fd913acb8b471122ecacf5da5ea6c` |
| `PinyonScript-Regular.ttf`   | Pinyon Script    | `licencias/OFL-PinyonScript.txt`   | `4aab130a6ed27f8b8117738c84a5602edf9300cdcc0651a9a65bf96f451ac29a` |

Origen: `https://github.com/google/fonts`, carpetas `ofl/crimsontext`, `ofl/dmserifdisplay`,
`ofl/poppins` y `ofl/pinyonscript` (descargadas el 1 de diciembre de 2026).

## Por qué estas y por qué aquí

- **Estáticas, no variables.** pdfkit embebe un subconjunto de la fuente copiando sus
  contornos; de una fuente variable solo sabe copiar el peso por defecto, así que la negrita
  saldría igual que la normal.
- **Ficheros completos, no subconjuntos «latin».** Un nombre como «Łukasz Żółć» o «Şahin»
  necesita letras que el subconjunto latino básico no trae. El PDF no engorda por eso: solo
  se embeben los caracteres que se usan.
- **En `assets/`, no en `src/`.** La imagen de producción borra `src/` y ejecuta `dist/`;
  desde los dos sitios la ruta es `../assets/fonts`.

## Para añadir una

1. El `.ttf` estático aquí, y su licencia en `licencias/`.
2. Su identificador en `EMBEDDED_FONTS` y el juego que la use en `FONT_SETS` (`src/fonts.ts`).
3. Una fila en la tabla de arriba, con su SHA-256.
4. El test «las familias de la casa cubren…» de `tests/pdf-renderer-design.test.ts`.
