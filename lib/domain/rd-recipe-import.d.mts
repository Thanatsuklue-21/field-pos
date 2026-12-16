export type RdSweetness='หวาน'|'หวานน้อย'|'ไม่หวาน'|'มาตรฐาน';
export interface RdRecipeExport{kind:'field-rd-recipe-export';version:1;dataUpdated?:string;recipes:{recipeId?:string;name?:string;updated?:string;menuId:string;variants:{sweetness:RdSweetness;items:Record<string,number>}[]}[];notReady?:unknown[]}
export interface RdChange{recipeId?:string;updated?:string;menuId:string;menuName:string;variant:string;sweetness:RdSweetness;from:Record<string,number>;to:Record<string,number>;kept:string[]}
export interface RdProblem{recipe:string;code:'menu_not_found'|'variant_not_found'|'ingredient_missing'|'empty_recipe';detail:string}
export declare const RD_EXPORT_KIND:'field-rd-recipe-export';
export declare const RD_EXPORT_VERSION:1;
export declare function parseRdRecipeExport(text:unknown):RdRecipeExport;
export declare function matchVariant<T extends {label:string}>(menu:{variants?:readonly T[]}|null|undefined,sweetness:RdSweetness):T|null;
export declare function planRdRecipeImport(data:RdRecipeExport,ctx?:{menus?:readonly {id:string;name:string;variants:readonly {label:string;recipe?:{items?:Record<string,number>}}[]}[];ingredients?:readonly {id:string;archived?:boolean}[]}):{changes:RdChange[];unchanged:RdChange[];problems:RdProblem[]};
