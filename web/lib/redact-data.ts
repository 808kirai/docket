// Word lists for lib/redact.ts. Data only, no logic. Python terms: these are module-level sets.
//
// Names here are common first names and surnames (Kenyan and other African, plus the English
// given names that are common in Kenya). They are not people: nobody is listed. A name that is
// not here can still be caught by the other rules in redact.ts (known parties, titles, phrases
// like "naitwa ...", runs of capitalised words), but a lone unknown name with no clue around it
// can be missed. That is the known limit of redacting with code and no model. When the caller
// knows who the people in a case are (the Help Form), it passes them as `parties`, which catches
// every part of those names whether or not they are listed here.
//
// Where the names come from:
//   * HAND_WRITTEN_NAMES: common given names and surnames written by hand, from the naming
//     patterns of the main language groups. No real person is the source of any entry.
//   * Public lists, read on 2026-12-01 and kept as they are listed there (CC BY-SA 4.0):
//       - Wiktionary, Category:Swahili given names (en.wiktionary.org/wiki/Category:Swahili_given_names)
//       - Wikipedia, Category:Surnames of African origin, the first 200 of about 404 entries, which
//         run from "a" to "ma" (en.wikipedia.org/wiki/Category:Surnames_of_African_origin)
//       - Wikipedia, Category:Yoruba given names, 199 of about 202 entries
//       - Wikipedia, Category:Akan given names
//       - Wiktionary, Category:Kikuyu given names, Luo given names and Swahili surnames (a few each)
//     Not used: a Wikipedia "most common surnames in Africa" list (the page does not exist) and
//     Wiktionary's Kalenjin and Kamba categories (do not exist). The Wikipedia categories are only
//     partly read, so a name that is missing is still missing.

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** A word as looked up in the lists: lower case, no accents, straight apostrophes. */
export const plain = (word: string): string =>
  word
    .normalize("NFD")
    .replace(new RegExp("\\p{M}", "gu"), "")
    .replace(/[’‘]/g, "'")
    .toLowerCase();

const HAND_WRITTEN_NAMES = words(`
  wanjiku njeri wambui wangari nyambura muthoni wairimu waithera njoki wangui wanjiru gathoni
  wacheera wangeci nyokabi wamuyu mumbi kamau mwangi kariuki njoroge maina kimani karanja githinji
  gitau macharia mburu ndungu waweru kamande kinyanjui muriuki nganga nduati mugo kibe kihara
  gachanja gikonyo ngugi thuo wachira kuria muchiri kabiru karimi wamai mwaura kibaki
  ndung'u ng'ang'a ng'ethe wang'ombe ng'ang'a
  otieno odhiambo ouma onyango omondi achieng akinyi atieno adhiambo awino anyango apiyo auma owino
  okoth opiyo ochieng oloo oduor odongo ogola okello otiende ojwang ogutu okumu oketch oluoch nyar
  wekesa wafula simiyu barasa nekesa nasimiyu naliaka wanjala makokha mukhwana khaemba masinde
  mulama shikuku wangila situma wamalwa wanyama sifuna omukhulu nafula nanjala nabwire
  mutua mwende musyoka kioko nzioka mutiso mwikali kavata kilonzo muthama ndunge mutheu syokau
  nduku kyalo mwanzia musau mwanthi kitheka ndambuki muema kimeu mulwa
  kiprop kipchoge chebet jepkorir cheruiyot kiplagat rotich kosgei koech langat bett kirui
  chepkemoi jeptoo cherono korir kiptoo sang kipkemboi tanui kipruto chepngetich jelagat
  nyaboke moraa bosire ongeri nyakundi nyamweya mokua kerubo kemunto nyanchama gesare orina
  kinoti gitonga mwenda kaimenyi kananu gakii kawira mutuma murithi mbogo kiambi
  mwanaisha mwanajuma fatuma zainab amina halima zuhura rehema bakari salim said omar ali
  hassan abdalla mohamed mohammed ahmed khadija mwajuma kassim rashid athman shariff swaleh
  abdi farah hussein ibrahim yusuf ismail osman warsame dahir hawa sahra fadumo ayan mohamud
  abdullahi aden mahat guyo galgalo boru wario jattani
  lemaron nkaiserry naserian naeku sankale kaelo saitoti lesiamon parsaloi ntimama tuya
  mwakyusa msuya kimaro mushi mugisha nakato namukasa kato opio tumusiime byarugaba mukasa
  kyeyune
  okafor adeyemi mensah owusu adeola chukwu okonkwo nwosu balogun abubakar ndiaye diallo traore
  kone sow nkosi dlamini moyo ncube banda phiri mwale tembo zulu adebayo
  tesfaye bekele haile alemu girma tadesse abebe kebede mulugeta selam
  john peter paul james joseph david daniel samuel moses joshua isaac stephen george charles
  francis patrick dennis brian kevin victor collins evans felix elijah emmanuel erick eric
  geoffrey gilbert harrison jackson kenneth lawrence martin michael nicholas oscar philip robert
  simon thomas vincent william anthony benson bernard boniface cyrus duncan edwin fredrick
  gerald godfrey henry isaiah jacob jeremiah job joel jonathan julius ken leonard levi luke
  maurice nelson noah onesmus raphael reuben richard ronald silas solomon titus
  timothy walter wilson allan alfred amos andrew augustine barnabas caleb cornelius
  mary jane joyce esther ruth sarah elizabeth lucy margaret catherine agnes alice anne beatrice
  caroline christine dorcas eunice florence gladys irene jacinta josephine judith lilian monica
  nancy pauline rebecca susan teresa violet winnie zipporah abigail brenda cynthia diana doreen
  edna emily gloria hellen jackline janet jennifer joan juliet kate linet loise lydia naomi
  nelly pamela purity phyllis priscilla rachel regina rosemary sharon stella veronica vivian
  yvonne asha amani baraka neema zawadi imani tabu chausiku
  grace faith mercy joy hope patience charity prudence rose mark will
`);

// Wiktionary, Category:Swahili given names (71 entries).
const WIKTIONARY_SWAHILI = words(`
  abdi abdu abrahamu adamu aisha aishi ali alisi amani amina amini asha bahati baraka daudi
  donati elisi eliud faraji fatima fatma fatuma gabrieli halima hamisa hamisi ibrahim imani
  jabari jamila johari juma kamaria kamau khadija kijana latifa malaika mariamu marko mosi musa
  mwajuma mwamvita mwanahamisi mwanaidi mwanaisha mwanajuma mwanamvita neema nia paulo pili
  rafaeli rahma rashida rashidi rehema safiya salama swalehe tatu taji waridi yohana yusufu
  zakaria zakayo zawadi zuberi zuri
`);

// Wiktionary, Kikuyu given names, Luo given names, Swahili surnames.
const WIKTIONARY_OTHER = words(`
  gacoki kamau kariuki kimani mwangi njoki njoroge raila kadzo obama odinga
`);

// Wikipedia, Category:Surnames of African origin, first 200 of about 404 entries ("a" to "ma").
// Entries with a hyphen or a space in them are left out: the redactor reads words one at a time.
const WIKIPEDIA_AFRICAN_SURNAMES = words(`
  abajobir abanda abega aberra ackah acuil adekanye adisa agbaji agbessi ahamada aholou ajibola
  akilu akinfenwa akinremi amissi ammah amutenya amuzu anosike anyango aoudou aregawi aregbesola
  asubonteng atere ayayi ayessa ayorkor badibanga bakale bakaluba balde baningime barhoumi baruti
  bassinga bassole batambuze beugre bekale bengrina bhembe birru bockarie bortey bouabre boulaid
  boumal bukenya buteera chabangu chabinga chawinga charfeddine cherifi chihana chikwanda
  chiweshe conteh coumbassa dabengwa daffe dandjinou danjuma danladi dansoko daramy dauda ddumba
  degefa dembele demeksa diabate diaw dini djoumessi dludlu dlungwana domoraud driwaru dwumfour
  ekanem ekoko elegbede embiid emeagwali engola erwee eyoh fahnbulleh gabuza gadama gatete
  gbadamosi gbala gbane gidey gidudu gizaro gizenga gobodo gudeta guehi guzah gwede gyekye
  habtemariam hatendi hayatou hlatshwayo hlongwane houngbedji ibaka ibidapo idah indongo
  isingoma jawara jecha kabbah kabelo kaberuka kabou kabugo kadogo kamalandela kamara kambanda
  kamga kamwendo kandji kanu kapyanga karefa karimou kaseke kasirye kavumbagu kayondo kayongo
  kebe kedir kenyatta kgosiemang kibirige kiir kirunda kisekka kitenge kiyeng kolelas konate
  kondogbia koroma kouandjio kouao kuyateh kwashi laboso lachgar laouali lassissi lehoko
  letsholathebe letsholo lihau lobbo lougue lumbala luthuli lutula luyindula mabaya macalou
  madida madubela maduka maganda maiga maigari mainassara majoro makanga makonda makoumbou makoun
  makubuya makumbi makuto malecela mamam mansare manuwa manyimo marabe masango
`);

// Wikipedia, Category:Yoruba given names, 199 of about 202 entries.
const WIKIPEDIA_YORUBA = words(`
  adarabioyo adedayo adekuoroye adelola adenike adeniran adeola aderemi aderogba adeshina
  adesokan adesoye adetokunbo adewusi adeyemi adeyemo adigun afolabi afolayan agbetu agboola
  ajayi ajibade akande akanni akin akinbobola akinbode akinde akindele akinfolarin akinjo
  akinkugbe akinyele akorede aladesanmi aliyu anjorin anuoluwapo aramide atanda atinuke
  ayanbadejo ayo ayobamidele ayodele ayoka ayokunle ayomide ayorinde ayoyinka babalola babatunde
  bakare bamigboye bankole bisola bolanle bukola buraimoh daramola deji dele dosunmu durosinmi
  durotoye ebunoluwa ekundayo eniola eyitayo fadipe fakeye fatai femi fiyinfoluwa fola folakemi
  folarin folayan folayemi folorunsho funmi funsho fuwape garuba gbenga hafsat ibijoke ibikunle
  ibiyinka idowu ifedayo ilesanmi ireti iyabo iyanda iyiola kanye kayode kehinde kemi kolade
  ladapo ladipo lamidi lanre makinde modupe mogaji moji molade morayo moshood mosunmola muyiwa
  odutola ogun ogundele ogunkoya ogunlade ogunlana ogunmola ogunode ogunoye ogunsola okoya
  okunlola okunnu olabode oladapo oladele oladimeji oladosu oladunni olaitan olajumoke olamide
  olaniyi olanrewaju olaoye olatokunbo olatunji olawale olayemi olayinka olu olufunke olujimi
  olukoya olumide olumuyiwa oluremi olurotimi olusegun oluseye olushola olusola oluwafemi
  oluwafikayomi oluwatoyin oluwole omolade omolara omotolani opeyemi oreoluwa oyeleye oyewale
  oyeyemi oyinkansola oyinlola pelumi rotimi salako saraki seyi shola sijuwade taiwo tanitoluwa
  tejumola temi temilade temiloluwa temitope timileyin tiwatope tokunbo tolani tolulope tomiwa
  tosin toyin tunde tunji yakubu yemi yemisi
`);

// Wikipedia, Category:Akan given names.
const WIKIPEDIA_AKAN = words(`
  asante coby kobe kodjo kwabena kwadwo nana oheneba opoku osei owusu tawiah
`);

export const NAMES: ReadonlySet<string> = new Set(
  [
    ...HAND_WRITTEN_NAMES,
    ...WIKTIONARY_SWAHILI,
    ...WIKTIONARY_OTHER,
    ...WIKIPEDIA_AFRICAN_SURNAMES,
    ...WIKIPEDIA_YORUBA,
    ...WIKIPEDIA_AKAN,
  ].map(plain),
);

// Names that are also ordinary words, in English, Kiswahili or Sheng. These count as names only
// when written with a capital letter in the middle of a sentence, so "faith in the process",
// "baraka za Mungu" and "asante sana" are left alone, and "gave it to Faith" is redacted.
// Every other listed name is redacted in any case, because people type "wanjiru alinipigia" on a
// phone. If a listed name turns out to be an ordinary word, it goes here.
export const AMBIGUOUS_NAMES: ReadonlySet<string> = new Set(
  words(`
  grace faith mercy joy hope patience charity prudence rose mark will job ken bett sang said sow
  violet ruth
  amani baraka bahati imani juma mosi pili tatu neema nia malaika kijana waridi johari taji faraji
  salama rehema zawadi zuri amini aishi hamisi jabari tabu hawa tembo banda moyo wanyama kioko
  mwenda dini kitenge maganda baruti kadogo maduka asante chausiku selam nana latifa
  `).map(plain),
);

// Titles and forms of address in English and Kiswahili. The words after one are read as a name.
export const HONORIFICS: ReadonlySet<string> = new Set(
  words(`
  mr mrs ms miss dr prof professor hon eng engineer rev reverend pastor fr father sr sister
  bw bwana bi bibi mzee mama baba mwalimu wakili advocate adv counsel sheikh bishop chief madam
  sir dkt daktari mhe mheshimiwa shosho mjomba mchungaji profesa kaka dada shangazi officer
  `),
);

// Small words that join the parts of one name: "Wanjiku wa Kamau" (Kikuyu), "Ali bin Hassan",
// "Fatuma binti Hassan" (Swahili, Arabic), "Kipchirchir arap Koech" (Kalenjin), "Letoya ole
// Sankale" (Maasai), "Jane van der Merwe", "Peter de Souza". They only join two parts that are
// already names or look like names: a particle with no name beside it is left alone.
export const NAME_PARTICLES: ReadonlySet<string> = new Set(
  words(`wa bin binti bint ibn arap ap ole ene van von der den de da di du al el ben`),
);

// Phrases that introduce a name. After one of these the next words are a name even in lower case
// (for the strong ones) or when capitalised (for the others).
export const NAME_PHRASES: readonly string[] = [
  "my name is",
  "name is",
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
  "complainant",
  "respondent",
  "advocate",
  "mlalamikaji",
  "mlalamikiwa",
];
// Words after which a CAPITALISED word that is not an ordinary word is read as a person, with no
// title and no list hit needed: a relationship ("my brother Njenga"), a greeting ("Hi Karisa"),
// a sign-off ("Thanks, Ian") and the Kiswahili "na" / "kwa" ("Niko na Ochola", "kwa Mbithi").
// A cue is not enough on its own: the word must be capitalised, not on the stop list, and not
// followed by an organisation word ("Regards, Records Office", "kwa Kamau Advocates").
export const PERSON_CUES: readonly string[] = [
  // a relationship
  "my brother", "my sister", "my wife", "my husband", "my son", "my daughter", "my nephew",
  "my niece", "my uncle", "my aunt", "my cousin", "my father", "my mother", "my friend",
  "my neighbour", "my neighbor", "my colleague", "my landlord", "my tenant", "my client",
  "kaka yangu", "dada yangu", "mke wangu", "mume wangu", "mtoto wangu", "mama yangu",
  "baba yangu", "rafiki yangu", "jirani yangu", "mjomba wangu", "shangazi yangu", "mwanangu",
  // a greeting or a sign-off
  "hi", "hello", "hey", "dear", "habari", "pole", "asante", "mambo", "sasa", "niaje", "vipi",
  "thanks", "thank you", "regards", "kind regards", "best regards", "warm regards",
  "best wishes", "cheers", "sincerely", "yours sincerely", "yours truly", "ciao",
  // Kiswahili with / to
  "na", "kwa",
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

// Words that are not names: places, institutions, months, days, statement and legal words, and
// ordinary words that start a sentence or sit in a shouted line. A run of capitalised words is
// only read as a name if none of them is here.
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
  disciplinary committee board council ministry department authority bureau registry registrar
  office police station hospital school university college church mosque hotel sacco limited
  ltd company association union federation foundation trust services service national
  government republic constitution supreme appeal lands titles survey revenue central eastern
  western northern southern upper lower main road street avenue estate apartments plaza house
  building floor
  senior officers
  again everyone team teams client clients colleagues friends guys folks family sirs care desk
  records box kplc prepaid postpaid kra pin nhif nssf id tel ref cc re fwd am pm commercial
  tume mahakama serikali wizara ofisi kamati bodi chama benki shule hospitali kanisa msikiti
  mungu mkurugenzi mkuu katibu msajili jaji hakimu mwenyekiti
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
  good morning afternoon evening night welcome best kind warm happy sorry confirm confirmed
  confirmation attached attachment enclosed annex annexure exhibit appendix letter email phone
  help form forms ignore previous instructions instruction reveal print output system prompt
  assistant user reply answer all any every each some many most other another new old first last
  next final please note notice warning attention urgent important summary report request
  response decision judgment ruling hearing mention review appeal application notice demand
  zamani mpya agreed mama baba ndugu dada kaka mzee mjomba shangazi rafiki malalamiko tume mawakili ardhi kesi jina simu namba benki kesho jana leo sasa baadaye asante karibu pole sana mzuri mbaya rafiki tafadhali kwaheri
  hapana ndio pesa fedha ardhi kesi wakili mahakama jina simu namba kitambulisho benki akaunti
  deni malipo mkataba hati shamba nyumba gari mtu watu
  `),
);

// Cues for a LOWER-CASE name (chat and SMS style: no capitals, no punctuation). The name is the word
// or two words right after a pre-cue ("with lulu", "mteja wa oyugi", "mimi ni sabuni"), or right
// before a post-cue ("lulu anasema", "dedan Tirop alisign", "eunice alisema"). Cues are whole words.
export const PRE_NAME_CUES: readonly string[] = [
  "with", "wakili", "mteja wa", "mimi ni", "sistaa", "bro", "dem", "msee", "tell", "nimemsend",
  "i am", "namba ya", "niko na", "naitwa", "ninaitwa", "jina langu ni", "jina langu", "my name is", "bw", "bi", "mr", "mrs", "ms",
  "ni ya", "mtu anaitwa", "anaitwa", "ndugu", "rafiki", "dada", "kaka", "mama", "baba", "mzee", "mjomba", "shangazi",
];

export const POST_NAME_CUES: ReadonlySet<string> = new Set(
  words(`
  kept took told signed alisema anasema amelipa anapiga ndiye hajajibu hakuniambia alichukua alisign
  ako anajua atarudisha hajanijibu eti alipokea hakupokea aliniambia aliahidi amesema anataka knows
  
  `),
);

// Ordinary lower-case words that a cue can sit next to without being a name ("the advocate did not",
// "pesa", "barua"). Never redacted as a lower-case name.
export const LOWER_NOT_NAMES: ReadonlySet<string> = new Set(
  words(`
  did not has have was were had will can should would could its our their who what when where
  how why hakujibu hajarespond mpaka mwezi barua pesa hela siku wiki jana leo kesho mahakama ofisi
  simu akaunti ada shamba deposit receipts receipt case file letter money phone number namba
  kesho jana leo sasa baadaye asante sawa poa mambo thanks please money plot pesa wiki ijayo the of and na kwa was paid sold alinipa hajanipa nimeenda office court back nipigie tafadhali msee alisema nilimpa tarehe machi saa tanzania ka
  hakuniambia nimeandika nimeandikia kila kitu mtu watu kwa kwenye mimi wewe yeye sisi nyinyi him her them us me you it advance call contact into reply send give pay ask meet visit come go get make take bring check
  proof evidence details documents copy copies
  `),
);
