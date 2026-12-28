import { readFileSync, writeFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { sha256 } from '../../report-evidence/scripts/evidence.ts'
import type { ArchiveManifest } from '../../report-evidence/scripts/prior.ts'

// Method 0 (stored) is intentional: no compression-version dependency, no
// timestamps, and even independently installed Nodes emit identical ZIP bytes.
export function zipBytes(files:Record<string,Uint8Array>):Buffer{
  const local:Buffer[]=[],central:Buffer[]=[]
  const entries=Object.entries(files).sort(([a],[b])=>Buffer.compare(Buffer.from(a),Buffer.from(b)))
  if(!entries.length||entries.length>0xffff)throw Error('ZIP entry count out of bounds.')
  let offset=0,centralSize=0
  for(const [name,bytes] of entries){
    if(!/^[a-zA-Z0-9._/-]+$/.test(name)||name.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Unsafe ZIP entry path.')
    const path=Buffer.from(name),length=bytes.length
    if(path.length>0xffff||length>0xffffffff||offset+30+path.length+length>0xffffffff)throw Error('ZIP64 is not supported.')
    const checksum=crc32(bytes),header=Buffer.alloc(30),directory=Buffer.alloc(46)
    header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4)
    header.writeUInt16LE(0x800,6);header.writeUInt16LE(0x21,12);header.writeUInt32LE(checksum,14)
    header.writeUInt32LE(length,18);header.writeUInt32LE(length,22);header.writeUInt16LE(path.length,26)
    directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(0x314,4);directory.writeUInt16LE(20,6)
    directory.writeUInt16LE(0x800,8);directory.writeUInt16LE(0x21,14);directory.writeUInt32LE(checksum,16)
    directory.writeUInt32LE(length,20);directory.writeUInt32LE(length,24);directory.writeUInt16LE(path.length,28)
    directory.writeUInt32LE((0o100600*65536)>>>0,38);directory.writeUInt32LE(offset,42)
    local.push(header,path,Buffer.from(bytes));central.push(directory,path)
    offset+=30+path.length+length;centralSize+=46+path.length
  }
  if(offset+centralSize>0xffffffff)throw Error('ZIP64 is not supported.')
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,...central,end])
}
export function exportZip(archive:{manifest:ArchiveManifest;manifestBytes:Uint8Array;files:Record<string,Uint8Array>},destination:string){
  if(!/\.zip$/i.test(destination))throw Error('Supply a new .zip output path.')
  const {manifest,manifestBytes,files}=archive
  if(Object.hasOwn(files,'manifest.json')||Object.keys(files).length!==Object.keys(manifest.files).length||Object.entries(files).some(([path,bytes])=>manifest.files[path]!==sha256(bytes)))throw Error('ZIP export requires the complete verified archive.')
  const bytes=zipBytes({...files,'manifest.json':manifestBytes})
  writeFileSync(destination,bytes,{flag:'wx',mode:0o600})
  const zipSha256=sha256(bytes)
  if(sha256(readFileSync(destination))!==zipSha256)throw Error('ZIP output readback differs.')
  return {zipFile:destination,zipSha256,zipEntryCount:Object.keys(files).length+1}
}
