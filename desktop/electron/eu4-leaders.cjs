const fs = require('node:fs');
const path = require('node:path');

function leaderFiles() {
  const descriptor = 'name="HEXSHIFT Leaders"\nsupported_version="1.37.*"\nversion="1.0"\n';
  const decisions = ['general','admiral'].map(type => `
  hexshift_${type} = {
    potential = { ai = no }
    allow = { ai = no }
    effect = {
      define_${type} = {
        fire = 9999
        shock = 9999
        manuever = 9999
        siege = ${type==='general'?9999:30}
      }
    }
    ai_will_do = { factor = 0 }
  }`).join('\n');
  const labels = ` hexshift_general_title:0 "HEXSHIFT | Recruit General"
 hexshift_general_desc:0 "Fire 9999 / Shock 9999 / Maneuver 9999 / Siege 9999"
 hexshift_admiral_title:0 "HEXSHIFT | Recruit Admiral"
 hexshift_admiral_desc:0 "Fire 9999 / Shock 9999 / Maneuver 9999 / Blockade 30"
`;
  const files = {
    'hexshift_leaders/decisions/hexshift_leaders.txt': 'country_decisions = {\n'+decisions+'\n}\n',
    'hexshift_leaders/descriptor.mod': descriptor
  };
  for (const lang of ['english','french','german','spanish']) {
    files['hexshift_leaders/localisation/hexshift_l_'+lang+'.yml']='\uFEFFl_'+lang+':\n'+labels;
  }
  files['hexshift_leaders.mod']=descriptor+'path="mod/hexshift_leaders"\n';
  return files;
}

function installLeaders(root) {
  const pending=[];
  for (const [name,content] of Object.entries(leaderFiles())) {
    const target=path.join(root,name);
    if (!fs.existsSync(target)) pending.push([target,content]);
    else if (fs.readFileSync(target,'utf8')!==content)
      throw new Error('기존 모드 파일과 충돌합니다. 덮어쓰지 않았습니다. '+name);
  }
  for (const [target,content] of pending) {
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,content,{flag:'wx'});
  }
}
module.exports={leaderFiles,installLeaders};
