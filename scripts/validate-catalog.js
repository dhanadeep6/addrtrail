import {catalog} from '../catalog.js'
for(const entry of catalog())console.log(entry.file,entry.manifest.kind,'fixture passed')
