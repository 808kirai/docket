// Word lists for lib/redact.ts. Data only, no logic. Python terms: these are module-level sets.
//
// Names here are common first names and surnames (Kenyan and other African, plus the English
// given names that are common in Kenya). They are not people: nobody is listed. A name that is
// not here can still be caught by the other rules in redact.ts (known parties, honorifics,
// phrases like "naitwa ...", runs of capitalised words), but a lone unknown name with no clue
// around it can be missed. That is the known limit of redacting with code and no model.

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

export const NAMES: ReadonlySet<string> = new Set(
  words(`
  wanjiku njeri wambui wangari nyambura muthoni wairimu waithera njoki wangui wanjiru gathoni
  wacheera wangeci nyokabi wamuyu mumbi kamau mwangi kariuki njoroge maina kimani karanja githinji
  gitau macharia mburu ndungu waweru kamande kinyanjui muriuki nganga nduati mugo kibe kihara
  gachanja gikonyo ngugi thuo wachira kuria muchiri kabiru karimi wamai mwaura kibaki kenyatta
  otieno odhiambo ouma onyango omondi achieng akinyi atieno adhiambo awino anyango apiyo auma owino
  okoth opiyo ochieng oloo oduor odongo ogola okello otiende ojwang ogutu okumu oketch oluoch nyar
  wekesa wafula simiyu barasa nekesa nasimiyu naliaka wanjala makokha mukhwana khaemba masinde
  mulama shikuku wangila situma juma wamalwa wanyama sifuna omukhulu nafula nanjala nabwire
  mutua mwende musyoka kioko nzioka mutiso mwikali kavata kilonzo muthama ndunge mutheu syokau
  nduku kyalo mwanzia musau mwanthi kitheka ndambuki muema kimeu mulwa
  kiprop kipchoge chebet jepkorir cheruiyot kiplagat rotich kosgei koech langat bett kirui
  chepkemoi jeptoo cherono korir kiptoo sang kipkemboi tanui kipruto chepngetich jelagat
  nyaboke moraa bosire ongeri nyakundi nyamweya mokua kerubo kemunto nyanchama gesare orina
  kinoti gitonga mwenda kaimenyi karimi kananu gakii kawira mutuma murithi mbogo kiambi
  mwanaisha hamisi mwanajuma fatuma zainab amina halima zuhura rehema bakari salim said omar ali
  hassan abdalla mohamed mohammed ahmed khadija mwajuma kassim rashid athman shariff swaleh
  abdi farah hussein ibrahim yusuf ismail osman warsame dahir hawa sahra fadumo ayan mohamud
  abdullahi aden mahat guyo galgalo boru wario jattani
  lemaron nkaiserry naserian naeku sankale kaelo saitoti lesiamon parsaloi ntimama tuya
  mwakyusa msuya kimaro mushi mugisha nakato namukasa kato opio tumusiime byarugaba mukasa
  kyeyune nyerere magufuli kikwete mkapa mwinyi
  okafor adeyemi mensah owusu adeola chukwu okonkwo nwosu balogun abubakar ndiaye diallo traore
  kone sow nkosi dlamini moyo ncube banda phiri mwale tembo zulu nkrumah achebe adebayo
  tesfaye bekele haile alemu girma tadesse abebe kebede mulugeta selam
  john peter paul james joseph david daniel samuel moses joshua isaac stephen george charles
  francis patrick dennis brian kevin victor collins evans felix elijah emmanuel erick eric
  geoffrey gilbert harrison jackson kenneth lawrence martin michael nicholas oscar philip robert
  simon thomas vincent william anthony benson bernard boniface cyrus duncan edwin fredrick
  gerald godfrey henry isaiah jacob jeremiah job joel jonathan julius ken leonard levi luke
  maurice nelson noah onesmus patrick raphael reuben richard ronald silas solomon titus
  timothy walter wilson allan alfred amos andrew augustine barnabas caleb cornelius
  mary jane joyce esther ruth sarah elizabeth lucy margaret catherine agnes alice anne beatrice
  caroline christine dorcas eunice florence gladys irene jacinta josephine judith lilian monica
  nancy pauline rebecca susan teresa violet winnie zipporah abigail brenda cynthia diana doreen
  edna emily gloria hellen jackline janet jennifer joan juliet kate linet loise lydia naomi
  nelly pamela purity phyllis priscilla rachel regina rosemary sharon stella veronica vivian
  yvonne asha amani baraka neema zawadi imani tabu chausiku
  grace faith mercy joy hope patience charity prudence rose mark will job
  `.toLowerCase()),
);

// Names that are also ordinary English words. They count as names only when written with a
// capital letter in the middle of a sentence, so "faith in the process" is left alone.
export const AMBIGUOUS_NAMES: ReadonlySet<string> = new Set(
  words(`
  grace faith mercy joy hope patience charity prudence rose mark will job ken bett sang said
  moses ali sow said kate pamela amani baraka imani tabu zawadi neema
  `.toLowerCase()),
);

// Titles and forms of address in English and Kiswahili. The words after one are read as a name.
export const HONORIFICS: ReadonlySet<string> = new Set(
  words(`
  mr mrs ms miss dr prof professor hon eng engineer rev reverend pastor fr father sr sister
  bw bwana bi bibi mzee mama baba mwalimu wakili advocate adv counsel sheikh bishop chief madam
  sir dkt daktari mhe mheshimiwa shosho mjomba mchungaji profesa kaka dada shangazi
  `),
);

// Phrases that introduce a name. After one of these the next words are a name even in lower case.
export const NAME_PHRASES: readonly string[] = [
  "my name is",
  "name is",
  "i am",
  "i'm",
  "this is",
  "name",
  "named",
  "jina langu ni",
  "jina langu",
  "jina ni",
  "jina",
  "naitwa",
  "ninaitwa",
  "anaitwa",
  "aitwaye",
  "anayeitwa",
  "mimi ni",
  "mshtakiwa",
  "complainant",
  "respondent",
  "advocate",
  "mlalamikaji",
  "mlalamikiwa",
];
// Of the phrases above, these are strong enough to take lower-case words as the name.
export const STRONG_NAME_PHRASES: ReadonlySet<string> = new Set([
  "my name is",
  "name is",
  "jina langu ni",
  "jina langu",
  "jina ni",
  "naitwa",
  "ninaitwa",
  "anaitwa",
  "aitwaye",
  "anayeitwa",
]);

// Capitalised words that are not names: places, institutions, months, days, statement and legal
// words, and words that start a sentence. A run of capitalised words is only read as a name if
// none of them is here.
export const NOT_NAMES: ReadonlySet<string> = new Set(
  words(`
  kenya nairobi mombasa kisumu nakuru eldoret kitengela thika machakos kiambu kajiado nyeri
  meru embu kisii kericho bomet kakamega bungoma busia siaya homa bay migori narok garissa
  wajir mandera marsabit isiolo turkana samburu baringo laikipia nyandarua murang kirinyaga
  tharaka nithi kitui makueni taita taveta kwale kilifi lamu tana river nandi uasin gishu
  trans nzoia elgeyo marakwet west pokot vihiga nyamira county kangemi kibera kawangware
  embakasi rongai ngong karen westlands kileleshwa kilimani langata ruiru juja athi
  africa east african uganda tanzania somalia ethiopia sudan rwanda burundi
  advocates complaints commission acc law society lsk court tribunal high magistrate judiciary
  act section sections regulations rules code conduct chapter cap order orders ihadr
  mpesa safaricom airtel equity kcb cooperative bank family absa stanbic ncba dtb nbk
  statement transaction transactions customer transfer funds received receipt withdraw withdrawn
  paid out balance details status completed failed reversal reversed pay bill buy goods airtime
  deposit overdraft charge fee loan business merchant payment sent send money account number
  january february march april may june july august september october november december
  januari februari machi aprili mei juni julai agosti septemba oktoba novemba desemba
  monday tuesday wednesday thursday friday saturday sunday
  jumatatu jumanne jumatano alhamisi ijumaa jumamosi jumapili
  the this that these those my our your his her their its there here when then what which who
  where why how please dear sir madam yours faithfully sincerely regards thank thanks hello hi
  habari mimi sisi wewe yeye wao huyu hawa huu hii hiki hizi kwa na ya wa la za ni si
  complaint complainant respondent case file reference date amount total plot land title deed
  sale agreement purchase price kes ksh ksh shillings shilingi
  i we he she they it you a an in on at of to for from by with and or but if as is are was were
  yes no not also after before during about since until while because however therefore
  `),
);
