const fs = require('fs');
const ResEdit = require('resedit');
const { NtExecutable, NtExecutableResource, Resource, Data } = ResEdit;
const [,, exePath, icoPath, outPath] = process.argv;
const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = NtExecutableResource.from(exe);
const ico = Data.IconFile.from(fs.readFileSync(icoPath));
Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));
const viList = Resource.VersionInfo.fromEntries(res.entries);
if (viList.length) {
  viList[0].setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: 'OpenRoad GT',
    FileDescription: 'OpenRoad GT',
    InternalName: 'OpenRoadGT',
    OriginalFilename: 'OpenRoadGT.exe',
    CompanyName: 'OpenRoad'
  });
  viList[0].outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(outPath, Buffer.from(exe.generate()));
console.log('patched ->', outPath, fs.statSync(outPath).size);
