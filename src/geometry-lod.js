// Explicit, versioned geometry quality. A pixel projection adjustment makes
// high-resolution views request detail earlier without oscillating at thresholds.
export const QUALITIES=Object.freeze(['coarse','medium','full']);
export const qualityRank=q=>QUALITIES.indexOf(q);
export function lodQuality(span,{previous=null,viewportHeight=600,settings={}}={}){
 const {coarseSpanM=500,fullSpanM=150,hysteresis=.20}=settings;
 const projectedSpan=span*600/Math.max(300,Math.min(1200,viewportHeight));
 if(previous==='coarse'&&projectedSpan>=coarseSpanM*(1-hysteresis))return 'coarse';
 if(previous==='full'&&projectedSpan<=fullSpanM*(1+hysteresis))return 'full';
 if(previous==='medium'&&projectedSpan>=fullSpanM*(1-hysteresis)&&projectedSpan<=coarseSpanM*(1+hysteresis))return 'medium';
 return projectedSpan>coarseSpanM?'coarse':projectedSpan>fullSpanM?'medium':'full';
}

export function overviewLod(span,{previous=false,viewportHeight=600,settings={}}={}){const {overviewSpanM=1500,hysteresis=.20}=settings;const projectedSpan=span*600/Math.max(300,Math.min(1200,viewportHeight));return projectedSpan>overviewSpanM*(previous?1-hysteresis:1+hysteresis);}
