import {configure} from './configuration.js'
configure(process.argv.slice(2))
console.log('Saved config.json. Keep it private and restart the server to load changes.')
