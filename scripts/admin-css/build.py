# Builds app/admin/admin.css from scripts/admin-css/admin.src.css: wraps it in
# @layer sa and marks every declaration !important.
# app/admin/admin.css is GENERATED - edit admin.src.css, then run:
#   python scripts/admin-css/build.py
import io, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', '..', 'app', 'admin', 'admin.css')
src = io.open(os.path.join(here, 'admin.src.css'), encoding='utf-8').read()
src = src.replace(".sa-root .sa-mini-table th, .sa-root .sa-mini-table td { padding: 3px 14px 3px 0;", ".sa-root .sa-mini-table th, .sa-root .sa-mini-table td { padding: 3px 0; padding-inline-end: 14px;")
src = re.sub(r"\.sa-root\[dir=\"rtl\"\] \.sa-mini-table th[^\n]*\n", "", src)
src = src.replace("box-shadow: inset 3px 0 0 var(--sa-warning);", "border-inline-start: 3px solid var(--sa-warning);")
src = src.replace(".sa-root .sa-chart-tip { position: absolute; top: 4px;", ".sa-root .sa-chart-tip { position: absolute; inset-block-start: 4px;")
keyframes = re.findall(r"@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}", src)
for k in keyframes: src = src.replace(k, '')
def body(m):
    out = []
    for d in m.group(1).split(';'):
        if not d.strip(): continue
        s = d.strip()
        if s.startswith('--') or '!important' in s: out.append(' ' + s + ';')
        else: out.append(' ' + s + ' !important;')
    return '{' + ''.join(out) + ' }'
src = re.sub(r"\{([^{}]*)\}", body, src)
head = '''/* Super Admin Control Center — styles.
 *
 * Conventions (read before adding rules):
 * 1. Everything is inside `@layer sa` and every declaration is `!important`.
 *    app/globals.css also applies to this page and styles bare elements under
 *    html[lang] with !important (fonts, sizes, line-heights of div / span / p /
 *    button / td / h1…). An !important declaration in a cascade layer beats
 *    every un-layered !important declaration whatever its specificity, so the
 *    console's rules always win; among the console's own rules, ordinary
 *    specificity and order decide. A rule added WITHOUT !important loses to
 *    every rule in this file.
 *    Consequence: an inline style cannot override a property set here. Where a
 *    component sets a value in `style`, the property is deliberately absent
 *    from the class (menu position, quota fill width, chart swatch colour) or
 *    goes through a custom property (--sa-table-max, --sa-col-min).
 * 2. Every selector starts with `.sa-root`; every class starts with `sa-`.
 * 3. Colours, radius and shadows are the custom properties on `.sa-root`.
 *    Colour is used for state only, and never alone (text + icon).
 * 4. Logical properties only (margin-inline-start, inset-inline-end,
 *    border-inline-start, text-align: start…). The one exception is the chart
 *    plot, which is left-to-right in every language on purpose.
 * 5. A module that needs rules of its own adds a CSS file beside its component
 *    (imported by it), wrapped in `@layer sa { … }`, following 1–4.
 */

@layer sa {
'''
out = head + src.strip() + '\n}\n\n' + '\n'.join(keyframes) + '\n'
io.open(target, 'w', encoding='utf-8', newline='\n').write(out)
print(len(out))
