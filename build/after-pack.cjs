const fs = require('node:fs')
const path = require('node:path')

// Chromium pieces Ember does not need for normal browsing.
const OPTIONAL = ['dxcompiler.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json']

module.exports = async function afterPack(context) {
  for (const name of OPTIONAL) fs.rmSync(path.join(context.appOutDir, name), { force: true })
}
