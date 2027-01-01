// Drowned City 런처가 읽는 distribution.json 을 만든다.
// 사용: node tools/gen-distribution.mjs            (GitHub 주소로)
//       node tools/gen-distribution.mjs --local <포트> <출력파일>   (이 PC 시험용)
// 서버 주소는 server-address.txt 에 적는다. 비어 있으면 런처가 "준비 중"으로 표시한다.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const MC = '26.3', LOADER = '0.20.1', PACK = '1.0.46', TAG = 'mods-v1'
const REPO = 'llipp9983/drowned-city-launcher-files'
const local = process.argv[2] === '--local' ? `http://127.0.0.1:${process.argv[3]}` : null
const out = local ? process.argv[4] : join(root, 'distribution.json')
const raw = local ?? `https://raw.githubusercontent.com/${REPO}/main`
const modBase = local ? `${local}/mods` : `https://github.com/${REPO}/releases/download/${TAG}`
const hash = (a, b) => createHash(a).update(b).digest('hex')
const get = async url => {
    const r = await fetch(url, { headers: { 'User-Agent': 'modpack-list-builder/1.0' } })
    if (!r.ok) throw new Error(`${r.status} ${url}`)
    return Buffer.from(await r.arrayBuffer())
}
const art = (buf, url) => ({ size: buf.length, MD5: hash('md5', buf), url })
// Fabric: 실행 정보 파일은 Fabric 쪽에서 날짜가 바뀔 수 있어 사본을 함께 올린다
const pf = join(root, 'fabric-profile.json')
if (!existsSync(pf)) writeFileSync(pf, await get(`https://meta.fabricmc.net/v2/versions/loader/${MC}/${LOADER}/profile/json`))
const pbuf = readFileSync(pf), profile = JSON.parse(pbuf)
const libs = await Promise.all(profile.libraries.map(async l => {
    const [g, a, v] = l.name.split(':')
    const url = `${l.url.replace(/\/?$/, '/')}${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}.jar`
    return { id: l.name, name: a, type: 'Library', artifact: art(await get(url), url) }
}))
const loader = libs.find(l => l.name === 'fabric-loader')
Object.assign(loader, { name: `Fabric Loader ${LOADER}`, type: 'Fabric', subModules: [
    { id: profile.id, name: 'Fabric Version Manifest', type: 'VersionManifest', artifact: art(pbuf, `${raw}/fabric-profile.json`) },
    ...libs.filter(l => l !== loader)] })
// 다른 제작자의 모드는 다시 올리지 않고 공식 배포처(Modrinth)에서 받게 한다
const shared = JSON.parse(readFileSync(join(root, 'modrinth.json')))
const mods = await Promise.all(shared.map(async m => {
    const info = JSON.parse(await get(`https://api.modrinth.com/v2/version_file/${m.sha1}?algorithm=sha1`))
    const f = info.files.find(x => x.hashes.sha1 === m.sha1)
    const buf = await get(f.url)
    if (hash('sha1', buf) !== m.sha1) throw new Error(`해시 불일치 ${m.name}`)
    return { id: `modrinth.mods:${m.name}:${m.version}@jar`, name: m.title, type: 'FabricMod', required: { value: m.required, def: true }, artifact: art(buf, f.url) }
}))
for (const f of readdirSync(join(root, 'mods')).filter(f => f.endsWith('.jar')).sort()) {
    const [, name, ver] = f.match(/^(.+?)-(\d[\w.+-]*)\.jar$/)
    mods.push({ id: `drownedcity.mods:${name}:${ver}@jar`, name, type: 'FabricMod', required: { value: true, def: true }, artifact: art(readFileSync(join(root, 'mods', f)), `${modBase}/${f}`) })
}
writeFileSync(out, JSON.stringify({ version: '1.0.0', rss: '', servers: [{
    id: 'drownedcity', name: 'Drowned City: Last Harbor', description: '가라앉은 도시와 마지막 항구', icon: `${raw}/icon.png`, version: PACK,
    address: readFileSync(join(root, 'server-address.txt'), 'utf8').trim(), minecraftVersion: MC, mainServer: true,
    autoconnect: readFileSync(join(root, 'server-address.txt'), 'utf8').trim() !== '',
    javaOptions: { supported: '>=25', suggestedMajor: 25 }, modules: [loader, ...mods] }] }, null, 2) + '\n')
console.log(`${out}: Fabric 라이브러리 ${libs.length}, 모드 ${mods.length}`)
