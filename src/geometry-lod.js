// Fixed world-meter thresholds, independent of resolution and resident quality.
export const QUALITIES=Object.freeze(['coarse','medium','full']);
export const qualityRank=q=>QUALITIES.indexOf(q);
export function lodQuality(span,{settings={}}={}){
 const {coarseSpanM=1000,fullSpanM=300}=settings;
 return span>coarseSpanM?'coarse':span>fullSpanM?'medium':'full';
}
export function overviewLod(span,{settings={}}={}){return span>(settings.overviewSpanM??settings.coarseSpanM??1000);}
