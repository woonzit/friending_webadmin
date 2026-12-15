// Legacy drafts may include an automatic credit in a caption, byline or separate
// paragraph. Only remove whole labels. Preserve genuine names, descriptions and
// reporting about technology, including mentions in the body of the article.
const english = '(?:illustration|image|photo(?:graph)?|picture|artwork|graphic|visual|text|article|story|content|caption|copy|report|post|credit)';
const creator = '(?:ai|artificial intelligence)';
const hungarian = '(?:kép|fotó|illusztráció|cikk|szöveg|tartalom|írás|forrás)';
const huCreator = '(?:ai|mi|mesterséges intelligenci[aá])';
const englishPrefix = '(?:(?:(?:this|the|an?) )?'+english+'(?: was| is)?[ :\\-]*)?';
const huPrefix = '(?:(?:a |az |ez a |ez az )?'+hungarian+'[ :\\-]*)?';
const disclosure = new RegExp('^(?:' + [
  englishPrefix+'(?:generated|created|produced|written|illustrated|made|edited) (?:by|with|using)(?: the help of)? (?:an? )?'+creator,
  englishPrefix+creator+'[- ](?:generated|created|written|produced|assisted)(?: '+english+')?',
  'ai (?:illustration|photo|artwork|image|graphic|visual)|newsroom illustration',
  english+' *: *'+creator,
  huPrefix+huCreator+'(?: által)?[- ](?:generált|készített|írt|létrehozott)(?: '+hungarian+')?',
  huPrefix+huCreator+'(?:-?val|-?vel| segítségével| felhasználásával) készült',
  huCreator+'[- ](?:kép|fotó|illusztráció)',
  hungarian+' *: *'+huCreator,
].join('|')+')$','iu');

function automaticLabel(value:string,credit:boolean) {
  const clean=value.trim().replace(/^[*_(\[]+|[*_.)\]]+$/g,"").replace(/[‑–—]/g,"-").replace(/\s+/g," ").trim();
  return clean.length<=160 && (disclosure.test(clean) || (credit && /^(?:ai|mi|artificial intelligence|mesterséges intelligenci[aá])$/iu.test(clean)));
}

export function publicationText(value="",credit=false):string {
  if (!/ai|mi\b|artificial intelligence|mesterséges intelligenci[aá]|newsroom illustration/iu.test(value)) return value;
  const parts=value.split(/([·|–—]|\s-\s|\r?\n|\s(?=[(\[]))/u);
  let result="",removed=false;
  for (let i=0;i<parts.length;i+=2) {
    if (automaticLabel(parts[i],credit)) {removed=true;continue;}
    result+=(result ? parts[i-1] : "")+parts[i];
  }
  return removed ? result.trim() : value;
}
