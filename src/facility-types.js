// Shared data-only facility selectors; Python imports the same JSON.
import definition from './business-config.json' with {type:'json'};
export const businessTypes=definition.types;
const matches=(tags,rule)=>Object.entries(rule).every(([k,v])=>v.includes(tags[k]));
export function inactiveFacility(tags){return ['disused','abandoned','vacant','demolished','construction'].some(k=>['yes','true'].includes(tags[k]))||['amenity','healthcare','shop','leisure','building'].some(k=>['disused','abandoned','vacant','demolished','construction'].includes(tags[k]))||Object.keys(tags).some(k=>/^(disused|abandoned|demolished):(?:amenity|healthcare|shop|leisure|building)$/.test(k));}
export function functionalFacility(tags){if(inactiveFacility(tags))return null;return businessTypes.find(t=>(t.matchAny??[t.match]).some(rule=>matches(tags,rule)))??null;}
export function businessType(tags){const functional=functionalFacility(tags);if(functional||inactiveFacility(tags))return functional;if(tags.amenity==='place_of_worship'&&tags.religion&&tags.religion!=='christian')return null;return businessTypes.find(t=>t.architectureMatch&&matches(tags,t.architectureMatch))??null;}
// Architectural evidence is independent from whether the facility is active.
export function facilityArchitecture(tags){const b=tags.building;if(!b||b==='no')return null;
 const explicit=businessTypes.find(t=>t.group==='facility'&&(t.architectureMatch&&matches(tags,t.architectureMatch)||['warehouse','industrial'].includes(t.id)&&(t.matchAny??[]).some(rule=>Object.hasOwn(rule,'building')&&matches(tags,rule))));if(explicit)return explicit.id;
 if(!['yes','commercial','retail','public','civic','office','service'].includes(b))return null;
 const t=functionalFacility(tags);return t?.group==='facility'?t.id:null;
}
