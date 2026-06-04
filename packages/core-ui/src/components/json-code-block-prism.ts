/**
 * Patched Prism 1.30+ (CVE-2024-53382). prism-react-renderer bundles an older
 * copy; we pass this instance via the `prism` prop so highlighting uses the
 * fixed runtime.
 */
import Prism from 'prismjs'
import 'prismjs/components/prism-json'

export { Prism }
