// Curated venue aliases: the names Google Scholar actually prints for venues whose
// official CCF / ICORE title reads differently ("Advances in Neural Information
// Processing Systems" vs "Conference on Neural Information Processing Systems",
// "International Conference on Management of Data" vs "ACM SIGMOD Conference", …).
//
// Each entry points at the dataset rows by abbreviation and lists extra names:
//   ccf / core    abbreviation (CCF `abbr`) / acronym (ICORE) of the target row
//   kind          'C' (default) or 'J' — which CCF index the row lives in
//   ccfTier       disambiguates two CCF rows with the same abbreviation (FSE)
//   ccfName       the same by the row's official name, where the tier is the same too (SEC: edge computing, and IFIP's information security)
//   coreRank      like ccfTier, for ICORE
//   coreName      like ccfName, for ICORE (ISC: information security, and industrial simulation)
//   abbrs         extra abbreviations, for both rows (CCF calls it "SIGKDD", CORE and everyone else "KDD")
//   exact         extra names for whole strings only: the start of a cut-off string is never read as one of them
//                 (a name that is also the start of other venues' names, "Machine Learning and …"). One that says "Conference" or the like is not read in its subject alone:
//                 "Multimedia Information Retrieval" is a book, the "International Conference on Multimedia Information Retrieval" is ICMR
//   former        names the venue had, or is printed under, that say "Workshop" where the list's name does not: found by name, and a string that carries one whole is the venue
//                 (any other "… Workshop on …" at it is a track); not part of the venue's wording otherwise, so they do not make its "Conference" a clash
//   renamed       the list's name for the row is a name the venue had (CORE's WACV: "IEEE Workshop on Applications of Computer Vision"): its "Workshop" is no longer what the venue is
//   fullOnly      extra names whose organisation is part of what they say ("USENIX ATC"): read whole, never as the bare acronym that is left once the organisation is dropped ("ATC")
//   noBareAcronym the acronym alone proves nothing: another, unranked venue is called the same ("SAC" is also ACM's Symposium on
//                 Applied Computing) — only the name counts
//   volumeAcronyms  acronyms the venue had that say nothing alone ("AH", UMAP's before 2009): read only in the title of a Springer volume whose words are the venue's
//   starts        visible starts of a cut-off string that are read as this venue although other venues begin the same way
//                 (the ACL Anthology's "Proceedings of the 23rd International Conference on Computational …" is COLING, not ICCSA);
//                 "annual" and any sponsor the start names (IEEE, ACM, a SIG) are part of the start: the IEEE's "… Conference on
//                 Computational …" is not COLING, and nothing here is a start that only some of the venue's years fit
//   uncut         names that are only read whole, with their organisation, in a string that Scholar did not cut off: where the cut ends the same words
//                 begin another venue's name (HiPC's old "IEEE International Conference on High Performance Computing" — its cut is as much HPCC's "… and Communications")
//   also          acronyms under which the venue ran before or its sponsor's in their place: in the parenthesis behind a name they do not say another event ("Working Conference on Reverse Engineering
//                 (WCRE)" is SANER); alone they are not read
//   literal       names that count only word for word, in a line that is not cut (years, ordinals and "annual" aside): "Annual Conference of IEEE Industrial Electronics" is IECON, the "IEEE International
//                 Symposium on Industrial Electronics" ISIE. With { name, before }: only in a line of an earlier year ("International Conference on High Performance Computing" is HiPC until 2014;
//                 since 2015 Springer prints it for the ISC High Performance conference in Germany)
//   volume        names of a journal that are also a field ("Computational Geometry"): they count for a line that has a volume, a journal's — "Computational geometry, 307-317, 2000" is a chapter of a book
//   trackVolume   the venue's proceedings come in two volumes and the second holds posters, panels, workshops or demos ("V. 2", "Vol. 2", "Volume 2", "Volume B"): a line that names
//                 that volume gets no rank (checked against ACM's own records, 2026-10-29: SIGCSE TS 2022–25, ITiCSE 2023, ICER 2022–26 — one- or two-page items —, SPLC 2011–25 — workshops,
//                 demos, tutorials)
//   edition       [a year, the edition held that year, every how many years (1 if left out), the first year the numbering holds for (if it was another before)]: the venue's numbering, checked against the venue's own lines in the corpora; a line whose
//                 edition number is more than two from it, for the line's year, is another venue's ("2015 18th International Conference on Computer and Information Technology" is
//                 Bangladesh's ICCIT, IEEE's CIT held its 15th). Only for venues whose names other events share
//   reach         a word of the venue's name, as written (or a list: any of them), that the visible start of a cut-off line must reach for the line to be this venue: before
//                 it, many events begin the same way ("… Conference on Computational Intelligence and …" is CIDM's start, and CICN's, CIDS's …; "mining" tells it). The venue
//                 stays a rival of a start it does not reach: no other venue claims it either. Only takes a badge away
//   volumeYear    [a year, the journal's volume that year] (a journal of one volume a year): a line whose volume is more than one from it, for the line's year, is another journal
//                 of the same name — the Chinese edition of SCIS, Argentina's own "Journal of Computer Science and Technology"
//   shadow        (an entry of its own, no ccf / core) acronyms of unranked events whose names boil down to the words of a ranked venue's: a string that names one of them
//                 by its acronym — "International Conference on Computer and Communications (ICCC)" is not INFOCOM, "International Congress on Image and Signal
//                 Processing (CISP)" not ICISP, "IEEE Region 10 Symposium (TENSYMP)" not TENCON — gets no badge from either list. An entry may be { acronym, with }:
//                 the acronym only counts when the string also holds that word ("ICCC" is ranked too, the Computational Creativity conference)
//                 It may also be { name }: an unranked event whose whole name, organisations included, boils down to words of a ranked venue's ("ACM Symposium on Applied Computing" is
//                 not CORE's Applied Computing Conference; "Proceedings of the ACM on Computer Graphics and Interactive Techniques" is a journal for I3D, HPG and SCA, not SIGGRAPH).
//                 With { name, since }: only for a line of that year or later. (Since 2018 a federation of services conferences, with Springer, has the names of the IEEE's: "International
//                 Conference on Web Services, 1-15, 2021" is as much its ICWS as theirs, whose lines say "IEEE"). With { name, not }: not where the string also has the word `not`
//                 ("International Conference on Information Security and Cryptology" is Inscrypt and Seoul's ICISC: only its acronym tells). With { name, whole: true }: not where the line is cut right behind the name
//                 ("International Conference on Parallel and Distributed Computing …" goes on as PDCAT's)
//                 Or { text, not }: words, as written (lower case, "in" is not "and"), that only an unranked event has; not where the string also has the word `not` ("International Conference
//                 on Bioinformatics Research and Applications" is ICBRA, ISBRA is a symposium; "Artificial Intelligence and Education" is not AIED)
//   periodicals   (an entry of its own, no ccf / core) whole titles of journals, magazines and newsletters that are on neither list and boil down to the words, or begin with the
//                 acronym, of a conference that is on one: "IEEE Security & Privacy" is a magazine, not the IEEE Symposium on Security and Privacy
//   issued        (an entry of its own too) titles of such journals that are nothing but a conference's acronym ("SPIN"): they count only for a line with a volume and an issue
//   names         extra names; case, punctuation, ordinals, years and words like
//                 "Proceedings of the" / "International" / "Conference" are ignored
//                 when matching, and ACM/IEEE/USENIX prefixes are optional.
// test/venues.test.js checks that every reference resolves to a real dataset row.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).aliases = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return [
    // ---- machine learning / AI
    { ccf: "NeurIPS", core: "NeurIPS", names: ["Advances in Neural Information Processing Systems", "Neural Information Processing Systems", "NIPS"] },
    { ccf: "AAAI", core: "AAAI", names: ["National Conference on Artificial Intelligence", "AAAI Conference on Artificial Intelligence"] },
    // AAMAS began in 2002 as the merger of the Autonomous Agents conference, ICMAS and ATAL; its proceedings (ACM, IFAAMAS) are titled without "Joint"
    { ccf: "AAMAS", core: "AAMAS", names: ["International Conference on Autonomous Agents", "International Conference on Multiagent Systems", "International Conference on Multi-Agent Systems", "International Conference on Autonomous Agents and Multiagent Systems"] },
    { ccf: "IJCAI", core: "IJCAI", names: ["International Joint Conference on Artificial Intelligence"] },
    { ccf: "AISTATS", core: "AISTATS", names: ["International Workshop on Artificial Intelligence and Statistics", "Artificial Intelligence and Statistics"] },
    { ccf: "COLT", core: "COLT", names: ["Conference on Learning Theory", "Annual Conference on Learning Theory", "Computational Learning Theory"] },
    { ccf: "UAI", core: "UAI", names: ["Conference on Uncertainty in Artificial Intelligence", "Uncertainty in Artificial Intelligence"] },
    // ECML (until 2007 its own conference) and PKDD (until 2007) are the two halves of one venue today
    { ccf: "ECML-PKDD", core: "ECML PKDD", abbrs: ["ECML", "PKDD", "ECML PKDD", "ECML-PKDD"], names: ["European Conference on Machine Learning", "European Conference on Principles and Practice of Knowledge Discovery in Databases", "European Conference on Principles of Data Mining and Knowledge Discovery", "Joint European Conference on Machine Learning and Knowledge Discovery in Databases", "European Conference on Machine Learning and Knowledge Discovery in Databases"], exact: ["Machine Learning and Knowledge Discovery in Databases"] },

    // ---- vision
    { ccf: "CVPR", core: "CVPR", names: ["IEEE Conference on Computer Vision and Pattern Recognition", "IEEE/CVF Conference on Computer Vision and Pattern Recognition", "IEEE Computer Society Conference on Computer Vision and Pattern Recognition", "Computer Vision and Pattern Recognition"] },
    { ccf: "ICCV", core: "ICCV", names: ["IEEE International Conference on Computer Vision", "IEEE/CVF International Conference on Computer Vision"] },
    { ccf: "ECCV", core: "ECCV", names: ["European Conference on Computer Vision"] },

    // ---- NLP
    { ccf: "ACL", core: "ACL", names: ["Association for Computational Linguistics", "Annual Meeting of the Association for Computational Linguistics"] },
    // (held as one event with another conference of the field: ACL's own meeting in 1998 and 2006 with COLING, in 2009, 2015 and 2021 with IJCNLP — DBLP files these years under ACL —, and IJCNLP's since 2020 with AACL, which no list has)
    { ccf: "ACL", core: "ACL", abbrs: ["ACL-IJCNLP", "IJCNLP-ACL", "COLING-ACL", "ACL-COLING"], exact: [
      "Annual Meeting of the Association for Computational Linguistics and the International Joint Conference on Natural Language Processing",
      "Joint Conference of the Annual Meeting of the ACL and the International Joint Conference on Natural Language Processing of the AFNLP",
      "International Conference on Computational Linguistics and Annual Meeting of the Association for Computational Linguistics",
      "Annual Meeting of the Association for Computational Linguistics and International Conference on Computational Linguistics",
      "Annual Meeting of the Association for Computational Linguistics and Conference of the European Chapter of the Association for Computational Linguistics"
    ], starts: ["Joint Conference of the Annual Meeting of the ACL", "Annual Meeting of the Association for Computational Linguistics and"] },
    { core: "IJCNLP", exact: [
      "Conference of the Asia-Pacific Chapter of the Association for Computational Linguistics and the International Joint Conference on Natural Language Processing",
      "International Joint Conference on Natural Language Processing and the Conference of the Asia-Pacific Chapter of the Association for Computational Linguistics",
      "Conference of the Asia-Pacific Chapter of the Association for Computational Linguistics"
    ], starts: ["Conference of the Asia-Pacific Chapter of the", "Conference of the Asia-Pacific Chapter of the Association"] },
    { ccf: "IPDPS", core: "IPDPS", exact: ["International Parallel Processing Symposium and Symposium on Parallel and Distributed Processing"] },
    { ccf: "EMNLP", core: "EMNLP", names: [
      "Joint SIGDAT Conference on Empirical Methods in Natural Language Processing and Very Large Corpora",
      "Empirical Methods in Natural Language Processing and the International Joint Conference on Natural Language Processing",
      "Joint Conference on Empirical Methods in Natural Language Processing and Computational Natural Language Learning"
    ], exact: ["Human Language Technology Conference and Conference on Empirical Methods in Natural Language Processing"], starts: ["Human Language Technology Conference and Conference on", "Human Language Technology Conference and Conference on Empirical"] },          // (HLT/EMNLP 2005)
    { ccf: "NAACL", core: "NAACL", names: [
      "Human Language Technology Conference of the North American Chapter of the Association for Computational Linguistics",
      "North American Chapter of the Association for Computational Linguistics: Human Language Technologies",
      "Human Language Technologies: The Annual Conference of the North American Chapter of the Association for Computational Linguistics",
      // the 2025 name
      "Nations of the Americas Chapter of the Association for Computational Linguistics",
      "Nations of the Americas Chapter of the Association for Computational Linguistics: Human Language Technologies"
    ], exact: ["Human Language Technology Conference of the NAACL", "Human Language Technology Conference of the NAACL, Main Conference"], starts: ["Human Language Technology Conference of the NAACL, Main"] },
    { ccf: "COLING", core: "COLING", names: ["International Conference on Computational Linguistics"], starts: ["International Conference on Computational"] },
    { core: "EACL", names: ["Conference of the European Chapter of the Association for Computational Linguistics", "European Chapter of the Association for Computational Linguistics"] },
    { ccf: "CoNLL", core: "CoNLL", names: ["Conference on Computational Natural Language Learning", "Computational Natural Language Learning", "SIGNLL Conference on Computational Natural Language Learning"],
      exact: ["Conference on Natural Language Learning", "Joint Conference on New Methods in Language Processing and Computational Natural Language Learning"] },
    { ccf: "Computational Linguistics", kind: "J", names: ["American Journal of Computational Linguistics"] },          // (until 1983)
    { ccf: "INTERSPEECH", core: "Interspeech", names: ["Conference of the International Speech Communication Association", "Annual Conference of the International Speech Communication Association", "Interspeech"] },
    { ccf: "ICASSP", names: ["IEEE International Conference on Acoustics, Speech and Signal Processing"] },

    // ---- data mining / databases / IR
    { ccf: "SIGKDD", core: "KDD", abbrs: ["KDD", "SIGKDD"], names: ["ACM SIGKDD International Conference on Knowledge Discovery and Data Mining", "SIGKDD International Conference on Knowledge Discovery in Data Mining", "Knowledge Discovery and Data Mining"] },
    { ccf: "WWW", core: "WWW", names: ["International Conference on World Wide Web", "International World Wide Web Conference", "World Wide Web Conference", "The Web Conference", "WWW Conference", "ACM Web Conference"] },
    { ccf: "SIGMOD", core: "SIGMOD", names: ["International Conference on Management of Data", "ACM SIGMOD International Conference on Management of Data", "ACM Special Interest Group on Management of Data", "Proceedings of the ACM on Management of Data"] },
    { ccf: "VLDB", core: "VLDB", names: ["Proceedings of the VLDB Endowment", "International Conference on Very Large Data Bases", "VLDB Conference"] },
    { ccf: "WISE", core: "WISE", names: ["International Conference on Web Information Systems Engineering"], starts: ["International Conference on Web Information"] },
    { ccf: "ICDE", core: "ICDE", names: ["IEEE International Conference on Data Engineering", "International Conference on Data Engineering"] },
    { ccf: "WSDM", core: "WSDM", names: ["ACM International Conference on Web Search and Data Mining", "International Conference on Web Search and Data Mining"] },
    { ccf: "CIKM", core: "CIKM", names: ["ACM International Conference on Information and Knowledge Management", "International Conference on Information and Knowledge Management"] },
    { ccf: "SIGIR", core: "SIGIR", names: ["International ACM SIGIR Conference on Research and Development in Information Retrieval", "ACM SIGIR Conference on Research and Development in Information Retrieval"] },
    { ccf: "RecSys", core: "RecSys", names: ["ACM Conference on Recommender Systems"] },

    // ---- graphics
    { ccf: "I3D", core: "I3DG", abbrs: ["SI3D"] },
    { ccf: "I3D", names: ["Symposium on Interactive 3D Graphics and Games", "Symposium on Interactive 3D Graphics"] },
    { ccf: "SGP", core: "SGP", names: ["Eurographics/ACM SIGGRAPH Symposium on Geometry Processing", "Eurographics Symposium on Geometry Processing", "Symposium on Geometry Processing"] },
    { ccf: "SCA", core: "SCA", names: ["Eurographics/ACM SIGGRAPH Symposium on Computer Animation", "ACM SIGGRAPH/Eurographics Symposium on Computer Animation", "Symposium on Computer Animation"] },
    // EGSR was the Eurographics Workshop on Rendering; its proceedings are "Rendering Techniques" (the ACM Digital Library: "Eurographics conference on Rendering Techniques")
    { ccf: "EGSR", names: ["Eurographics Workshop on Rendering", "Eurographics Workshop on Rendering Techniques", "Eurographics Rendering Workshop", "Eurographics Conference on Rendering Techniques", "Rendering Techniques"] },
    { core: "SiggraphA", names: ["ACM SIGGRAPH Asia", "SIGGRAPH Asia", "ACM SIGGRAPH Asia Papers", "SIGGRAPH Asia Papers", "ACM SIGGRAPH Asia Technical Papers", "SIGGRAPH Asia Technical Papers"] },

    // ---- HCI
    { ccf: "CHI", core: "CHI", names: ["ACM Conference on Human Factors in Computing Systems", "SIGCHI Conference on Human Factors in Computing Systems", "Conference on Human Factors in Computing Systems", "CHI Conference on Human Factors in Computing Systems"] },
    { ccf: "UIST", core: "UIST", names: ["ACM Symposium on User Interface Software and Technology"] },
    // CCF calls AVI an "International Working Conference", CORE (and ACM) an "International Conference"
    { ccf: "AVI", names: ["International Conference on Advanced Visual Interfaces"] },
    { core: "AVI", names: ["International Working Conference on Advanced Visual Interfaces"] },
    { ccf: "CSCW", core: "CSCW", names: ["ACM Conference on Computer Supported Cooperative Work", "ACM Conference on Computer-Supported Cooperative Work and Social Computing", "Computer Supported Cooperative Work"] },
    // ESWC was the European Semantic Web Conference until 2014; UMAP is spelled "Modeling" by its own publishers (CORE: "Modelling")
    { ccf: "ESWC", core: "ESWC", names: ["European Semantic Web Conference"] },
    { core: "UC", abbrs: ["UCNC"] },
    { core: "Petri Nets", abbrs: ["ICATPN"], names: ["Applications and Theory of Petri Nets"] },
    // (IFIP TC 11's conference, "SEC": its volumes are "ICT Systems Security and Privacy Protection" since 2013)
    { ccf: "SEC", ccfName: "IFIP International Information Security Conference", core: "IFIP SEC", names: ["International Conference on ICT Systems Security and Privacy Protection"], fullOnly: ["IFIP Information Security Conference", "IFIP International Information Security and Privacy Conference", "IFIP TC 11 Information Security and Privacy Conference", "IFIP TC 11 International Information Security Conference", "IFIP TC11 International Information Security Conference"], reach: "security" },
    // (without the IFIP its CORE name is anybody's: "Information Security and Privacy" is the title of ACISP's volumes, "International Conference on …" a name others have)
    { shadow: [{ name: "Information Security and Privacy" }, { name: "Information Security and Privacy Conference" }, { name: "International Conference on Information Security and Privacy" }] },
    { ccf: "IFIP WG 11.9", names: ["IFIP WG 11.9 International Conference on Digital Forensics"], fullOnly: ["IFIP International Conference on Digital Forensics"] },          // (without the IFIP the name is any other's)
    { ccf: "IJTCS-FAW", names: ["International Joint Conference on Theoretical Computer Science - Frontiers of Algorithmics"] },
    { core: "DNA", names: ["International Workshop on DNA-Based Computers", "International Meeting on DNA Computing", "International Conference on DNA Computing"] },
    { core: "RO-MAN", names: ["IEEE RO-MAN: The IEEE International Symposium on Robot and Human Interactive Communication"] },
    { core: "EMAS", names: ["International Workshop on Engineering Multi-Agent Systems"] },
    { core: "CLEI", names: ["Latin American Computing Conference", "Latin American Computer Conference", "Latin American Conference in Informatics"] },
    { core: "ICCI", abbrs: ["ICCI*CC"], names: ["IEEE International Conference on Cognitive Informatics and Cognitive Computing"] },
    { core: "RTCSA", names: ["International Conference on Real-Time Computing Systems and Applications", "International Workshop on Real-Time Computing Systems and Applications"] },
    { ccf: "SIGMETRICS", core: "SIGMETRICS", names: ["ACM SIGMETRICS/PERFORMANCE Joint International Conference on Measurement and Modeling of Computer Systems"] },
    { core: "VTC", names: ["IEEE Semiannual Vehicular Technology Conference", "IEEE VTS Vehicular Technology Conference"] },
    { core: "GWC", names: ["Global WordNet Conference"] },
    { core: "IEEE CCNC", abbrs: ["CCNC"] },
    { core: "IEEE ADPRL", abbrs: ["ADPRL"] },
    { core: "IEEE CIFEr", abbrs: ["CIFEr"], names: ["IEEE/IAFE Conference on Computational Intelligence for Financial Engineering", "IEEE/IAFE/INFORMS Conference on Computational Intelligence for Financial Engineering"] },
    { ccf: "TASE", names: ["IEEE International Symposium on Theoretical Aspects of Software Engineering", "IFIP/IEEE International Symposium on Theoretical Aspects of Software Engineering"] },
    { ccf: "MSWiM", core: "MSWIM", names: ["ACM International Symposium on Modeling, Analysis and Simulation of Wireless and Mobile Systems", "ACM Symposium on Modeling, Analysis, and Simulation of Wireless and Mobile Systems"] },
    { core: "HRI", names: ["ACM SIGCHI/SIGART Conference on Human-Robot Interaction"] },
    { core: "RSP", names: ["International Symposium on Rapid System Prototyping"] },
    { ccf: "SSDBM", core: "SSDBM", names: ["International Working Conference on Scientific and Statistical Database Management"] },
    { core: "HPSR", names: ["International Conference on High Performance Switching and Routing"] },
    { ccf: "CoopIS", core: "CoopIS", names: ["IFCIS International Conference on Cooperative Information Systems"] },
    { ccf: "NDSS", core: "NDSS", abbrs: ["SNDSS"], names: ["Internet Society Symposium on Network and Distributed System Security", "Internet Society Symposium on Network and Distributed Systems Security"] },
    { core: "ITiCSE", names: ["Annual SIGCSE/SIGCUE ITiCSE Conference on Innovation and Technology in Computer Science Education", "Annual Joint Conference on Innovation and Technology in Computer Science Education"] },
    { ccf: "CSCW", core: "CSCW", names: ["Anniversary Conference on Computer Supported Cooperative Work"] },
    { ccf: "ICCCN", core: "ICCCN", abbrs: ["IC3N"] },
    { ccf: "SIGCOMM", core: "SIGCOMM", uncut: ["Annual Conference of the ACM Special Interest Group on Data Communication on the Applications, Technologies, Architectures, and Protocols for Computer Communication"] },
    { core: "DIGRA", names: ["Digital Games Research Association Conference", "DiGRA International Conference"] },
    { core: "EvoApplications", names: ["European Conference on the Applications of Evolutionary Computation"] },
    { ccf: "PETS", core: "PETS", abbrs: ["PoPETs"] },
    { core: "ALIFE", names: ["International Conference on the Synthesis and Simulation of Living Systems", "Conference on Artificial Life"] },
    { core: "IEEE Alife", names: ["IEEE Symposium on Artificial Life"], abbrs: ["ALIFE"] },
    { ccf: "ASP-DAC", names: ["ASP-DAC Asia and South Pacific Design Automation Conference"] },
    { core: "FLINS", names: ["International FLINS Conference on Computational Intelligence in Decision and Control", "International FLINS Conference on Uncertainty Modelling in Knowledge Engineering and Decision Making"] },
    { core: "EDOC", names: ["International Enterprise Distributed Objects Computing Conference"] },
    { core: "ETRA", names: ["Eye Tracking Research and Applications Symposium"] },
    { core: "ICT4AWE", abbrs: ["ICT4AgeingWell"] },
    // (UM and AH merged into UMAP in 2009)
    { core: "UMAP", volumeAcronyms: ["AH"], names: ["International Conference on User Modeling, Adaptation, and Personalization", "International Conference on User Modeling", "International Conference on Adaptive Hypermedia and Adaptive Web-Based Systems"] },
    // Hot Chips is one venue under two acronyms (CCF "HOT CHIPS", CORE "HOTCHIPS (HCS)"): not a disagreement between the lists
    { ccf: "HOT CHIPS", core: "HOTCHIPS (HCS)", names: ["Symposium on High Performance Chips"] },
    // more venues the two lists give different acronyms (CSFW was the workshop, CSF is the symposium; CCF has two cloud rows)
    { ccf: "CSFW", core: "CSF", names: ["IEEE Computer Security Foundations Workshop", "IEEE Computer Security Foundations Symposium", "Workshop on Computer Security Foundations"] },
    { ccf: "WiSec", core: "ACM_WiSec", names: ["ACM Conference on Security and Privacy in Wireless and Mobile Networks"] },
    { ccf: "IEEE CEC", core: "CEC", names: ["IEEE Congress on Evolutionary Computation"], also: ["ICEC"] },
    { ccf: "IEEE BigData", core: "BigData", names: ["IEEE International Conference on Big Data"] },
    { ccf: "IEEE CLOUD", core: "CLOUD", names: ["IEEE International Conference on Cloud Computing"] },
    { ccf: "SSE", core: "IEEE SSE", names: ["IEEE International Conference on Software Services Engineering"], also: ["SCC"] },

    // ICMI was the International Conference on Multimodal Interfaces until 2005 (CORE keeps the old name in a parenthesis)
    { ccf: "ICMI", core: "ICMI", names: ["International Conference on Multimodal Interfaces", "IEEE International Conference on Multimodal Interfaces"] },
    { ccf: "UbiComp", names: ["Ubicomp", "ACM International Joint Conference on Pervasive and Ubiquitous Computing", "International Conference on Ubiquitous Computing", "ACM Conference on Ubiquitous Computing"] },

    // ---- systems / architecture / networking
    // DATE: the name in full (a string Scholar cut right after "Conference and …" has nothing else to match)
    { ccf: "DATE", core: "DATE", names: ["Design, Automation and Test in Europe Conference and Exhibition", "Design Automation and Test in Europe Conference and Exhibition", "Design, Automation, and Test in Europe"] },
    { ccf: "SOSP", core: "SOSP", names: ["ACM Symposium on Operating Systems Principles", "Symposium on Operating Systems Principles", "ACM SIGOPS Symposium on Operating Systems Principles"] },
    { ccf: "OSDI", core: "OSDI", names: ["USENIX Symposium on Operating Systems Design and Implementation"] },
    { ccf: "NSDI", names: ["USENIX Symposium on Networked Systems Design and Implementation", "Symposium on Networked Systems Design and Implementation", "Symposium on Network System Design and Implementation"] },
    { ccf: "EuroSys", core: "EuroSys", names: ["European Conference on Computer Systems", "Conference on Computer Systems", "ACM European Conference on Computer Systems", "ACM SIGOPS/EuroSys European Conference on Computer Systems"] },
    { ccf: "ACM SIGOPS ATC", core: "USENIX", abbrs: ["USENIX ATC"], fullOnly: ["USENIX ATC"], names: ["USENIX Annual Technical Conference", "USENIX Technical Conference"] },          // ("USENIX ATC" is not also the bare "ATC": that is CORE's Advanced and Trusted Computing)
    { ccf: "FAST", core: "FAST", names: ["USENIX Conference on File and Storage Technologies"] },
    { ccf: "ASPLOS", core: "ASPLOS", names: ["International Conference on Architectural Support for Programming Languages and Operating Systems"] },
    // software engineering: the maintenance conference became ICSME in 2014 (CORE keeps the old name in a parenthesis)
    { ccf: "ICSME", core: "ICSME", abbrs: ["ICSM"], names: ["International Conference on Software Maintenance", "IEEE International Conference on Software Maintenance"] },
    // a cut-off "… Conference on Distributed Computing …" is ICDCS (DISC is a symposium)
    { ccf: "ICDCS", core: "ICDCS", names: ["International Conference on Distributed Computing Systems"] },
    // the CCF row spells it "Function Programming"
    { ccf: "ICFP", core: "ICFP", names: ["International Conference on Functional Programming", "ACM SIGPLAN International Conference on Functional Programming"] },
    { ccf: "ISCA", core: "ISCA", names: ["International Symposium on Computer Architecture", "Annual International Symposium on Computer Architecture", "ACM/IEEE Annual International Symposium on Computer Architecture"] },
    { ccf: "MICRO", core: "MICRO", names: ["IEEE/ACM International Symposium on Microarchitecture", "International Symposium on Microarchitecture"] },
    // HPDC was an IEEE symposium until 2008 (CCF and CORE name the ACM one): without this name a cut-off "13th IEEE International
    // Symposium on High performance …" reads as HPCA
    { ccf: "HPDC", core: "HPDC", names: ["IEEE International Symposium on High Performance Distributed Computing", "International Symposium on High Performance Distributed Computing"] },
    { ccf: "HPCA", core: "HPCA", names: ["IEEE International Symposium on High Performance Computer Architecture", "International Symposium on High-Performance Computer Architecture"] },
    { ccf: "SC", core: "SC", names: ["International Conference for High Performance Computing, Networking, Storage and Analysis", "Supercomputing", "ACM/IEEE Conference on Supercomputing", "ACM/IEEE Supercomputing Conference", "Conference on Supercomputing"] },
    // (GPCE's name in its proceedings of the 2010s, "Generative Programming: Concepts and Experiences" — the corpus's 2015 and 2016 titles; CORE keeps the older "… and Component Engineering")
    { core: "GPCE", names: ["International Conference on Generative Programming: Concepts and Experiences", "ACM SIGPLAN International Conference on Generative Programming: Concepts and Experiences"] },
    { ccf: "SIGCOMM", core: "SIGCOMM", names: [
      "ACM SIGCOMM Conference", "Conference on Applications, Technologies, Architectures, and Protocols for Computer Communication",
      "Conference on Applications, Technologies, Architectures, and Protocols for Computer Communications",          // (ACM's proceedings of 2003 on print the plural)
      "ACM Special Interest Group on Data Communication", "SIGCOMM Conference on Data Communication"
    ] },
    { ccf: "INFOCOM", core: "INFOCOM", names: ["IEEE Conference on Computer Communications", "IEEE INFOCOM", "Annual Joint Conference of the IEEE Computer and Communications Societies"] },
    // (MobiCom 1996–1999 was an ACM/IEEE conference: "Proceedings of the 3rd annual ACM/IEEE international conference on Mobile …")
    { ccf: "MobiCom", core: "MOBICOM", names: ["ACM International Conference on Mobile Computing and Networking", "International Conference on Mobile Computing and Networking", "ACM/IEEE International Conference on Mobile Computing and Networking"] },
    // CORE spells IV "Visualisation"; Scholar prints the American spelling (and "Information Visualization in Biomedical Informatics" is another venue)
    { core: "IV", names: ["International Conference on Information Visualization"], starts: ["International Conference on Information Visualization"] },
    // FSTTCS as the IARCS printed it in 2015 and after: "35th IARCS Annual Conference on Foundations of Software Technology and …"
    { ccf: "FSTTCS", names: ["IARCS Annual Conference on Foundations of Software Technology and Theoretical Computer Science"], starts: ["IARCS Annual Conference on Foundations of Software Technology and"] },
    // PKC as the IACR's own series prints it: "IACR International Conference on Public-Key Cryptography" (no other conference is called that)
    { ccf: "PKC", core: "PKC", names: ["IACR International Conference on Public-Key Cryptography"] },
    // CCC until 1995 was the Conference on Structure in Complexity Theory
    { ccf: "CCC", core: "CCC", names: ["Annual Conference on Structure in Complexity Theory", "IEEE Annual Conference on Structure in Complexity Theory"], starts: ["IEEE Annual Conference on Structure in Complexity Theory", "Annual Conference on Structure in Complexity Theory"] },
    // FoSSaCS, as ETAPS and Springer print it: "… Foundations of Software Science and Computation Structures" (CORE has "Computational")
    { core: "FOSSACS", names: ["International Conference on Foundations of Software Science and Computation Structures"] },
    // ICWSM's first name, which the AAAI printed: "AAAI International Conference on Weblogs and Social Media"
    { ccf: "ICWSM", core: "ICWSM", names: ["International Conference on Weblogs and Social Media"] },
    // CORE names ITiCSE "Annual Conference on …"; Scholar prints the SIGCSE conference (the SIGCSE Technical Symposium is another venue)
    { core: "ITiCSE", names: ["ACM SIGCSE Conference on Innovation and Technology in Computer Science Education", "SIGCSE Conference on Innovation and Technology in Computer Science Education", "International Conference on Innovation and Technology in Computer Science Education"] },
    // LPAR's current name (CORE lists the older "Logic Programming and Automated Reasoning"); ACII's (CORE's name stops at "Intelligent"); ISoLA's, which Scholar prints without its subtitle
    { core: "LPAR", names: ["International Conference on Logic for Programming, Artificial Intelligence and Reasoning"] },
    // (the joint event of the Web Intelligence conference and the Intelligent Agent Technology conference: CORE's WI, "previously joint with" it)
    { core: "WI", names: ["IEEE/WIC/ACM International Conference on Web Intelligence and Intelligent Agent Technology", "IEEE/WIC/ACM International Joint Conference on Web Intelligence and Intelligent Agent Technology", "IEEE/WIC/ACM International Joint Conferences on Web Intelligence and Intelligent Agent Technologies", "Web Intelligence and Intelligent Agent Technology"] },
    // (the 2000 volume title)
    { core: "EKAW", names: ["Knowledge Engineering and Knowledge Management Methods, Models, and Tools"] },
    // (the symposium's older title in the singular — "Second IEEE Symposium on Computer and Communications" is ISCC, not INFOCOM — and the symposium CORE calls a conference)
    { ccf: "ISCC", core: "ISCC", names: ["IEEE Symposium on Computer and Communications"] },
    { core: "RO-MAN", names: ["IEEE International Symposium on Robot and Human Interactive Communication"] },
    // (CORE words these with a typo or a different last word: "Personal and Indoor Mobile Radio Conference", "ACM-SIGRAPH …", "… Financial Engineering"; the VIS of 2024 is "Visualization and Visual Analytics",
    // the Visualization conference)
    { core: "PIMRC", names: ["IEEE International Symposium on Personal, Indoor and Mobile Radio Communications"] },
    { core: "IEEE CIFEr", names: ["IEEE Symposium on Computational Intelligence for Financial Engineering and Economics", "IEEE Conference on Computational Intelligence for Financial Engineering & Economics"] },
    { ccf: "I3D", core: "I3DG", names: ["ACM SIGGRAPH Symposium on Interactive 3D Graphics and Games", "Symposium on Interactive 3D Graphics and Games"] },
    // (IPDPS began as two symposia, the International Parallel Processing Symposium and the Symposium on Parallel and Distributed Processing, that merged in 1998)
    { ccf: "IPDPS", core: "IPDPS", abbrs: ["SPDP", "IPPS"], names: ["Merged International Parallel Processing Symposium and Symposium on Parallel and Distributed Processing", "International Parallel Processing Symposium", "IEEE Symposium on Parallel and Distributed Processing"] },
    { ccf: "IEEE VIS", core: "IEEE VIS", names: ["IEEE Visualization and Visual Analytics"] },          // (the symposium on Information Visualization, 1995–2006, is not VIS: CCF's VIS is the Visualization conference of DBLP's conf/visualization)
    // (the years a conference was held jointly with another say so in the title: "Joint" is part of the name those years)
    { ccf: "RE", core: "RE", names: ["IEEE Joint International Conference on Requirements Engineering", "IEEE Joint International Requirements Engineering Conference"] },
    { ccf: "SIGMETRICS", core: "SIGMETRICS", names: ["Joint International Conference on Measurement and Modeling of Computer Systems", "ACM SIGMETRICS Joint International Conference on Measurement and Modeling of Computer Systems"] },
    // (the conference calls itself both: "InSITE: Informing Science + IT Education Conference", and "… Joint Conference" in some years)
    { core: "InSITE", names: ["Informing Science and Information Technology Education Joint Conference", "Informing Science and IT Education Joint Conference", "Informing Science and IT Education Conference"] },
    // (Shape Modeling International was the Shape Modeling Applications conference until 2007)
    { ccf: "SMI", names: ["International Conference on Shape Modeling and Applications", "IEEE International Conference on Shape Modeling and Applications"] },
    { core: "ACII", names: ["International Conference on Affective Computing and Intelligent Interaction"] },
    { core: "ISoLA", names: ["International Symposium on Leveraging Applications of Formal Methods"] },
    // XP's first names, before it became the conference on agile software development
    { core: "XP", names: ["International Conference on Extreme Programming", "International Conference on Extreme Programming and Agile Processes in Software Engineering", "International Conference on Agile Software Development"] },
    { ccf: "SIGMETRICS", core: "SIGMETRICS", names: ["Proceedings of the ACM on Measurement and Analysis of Computing Systems", "ACM SIGMETRICS International Conference on Measurement and Modeling of Computer Systems"] },
    { core: "EC", names: ["ACM Conference on Electronic Commerce", "ACM Conference on Economics and Computation"] },
    // IPCCC before 2000: the Phoenix Conference on Computers and Communications (OpenAlex files its proceedings under that name, "IPCCC", as the IEEE's series)
    { ccf: "IPCCC", core: "IPCCC", names: ["International Phoenix Conference on Computers and Communications"] },

    // ---- security / crypto
    { ccf: "CCS", core: "CCS", names: ["ACM SIGSAC Conference on Computer and Communications Security", "ACM Conference on Computer and Communications Security"] },
    { ccf: "S&P", core: "SP", names: ["IEEE Symposium on Security and Privacy", "Symposium on Security and Privacy"] },
    { ccf: "USENIX Security", core: "USENIX-Security", names: ["USENIX Security Symposium"], also: ["SEC"] },
    { ccf: "NDSS", core: "NDSS", names: ["Network and Distributed System Security Symposium", "Network and Distributed Systems Security Symposium"] },
    { ccf: "CRYPTO", core: "CRYPTO", names: ["Annual International Cryptology Conference", "International Cryptology Conference", "Advances in Cryptology - CRYPTO"] },
    { ccf: "EUROCRYPT", core: "EuroCrypt", names: ["Annual International Conference on the Theory and Applications of Cryptographic Techniques", "Advances in Cryptology - EUROCRYPT"] },

    // ---- software engineering / PL / theory / graphics
    { ccf: "ICSE", core: "ICSE", names: ["International Conference on Software Engineering", "IEEE/ACM International Conference on Software Engineering", "ACM/IEEE International Conference on Software Engineering"] },
    { ccf: "FSE", ccfTier: "A", core: "FSE", coreRank: "A*", abbrs: ["ESEC/FSE"], names: [
      "Joint Meeting on Foundations of Software Engineering", "ACM SIGSOFT Symposium on the Foundations of Software Engineering",
      "European Software Engineering Conference and Symposium on the Foundations of Software Engineering", "ESEC/FSE",
      // the ACM Digital Library's titles of 2003, 2005 and 2011
      "ACM SIGSOFT Symposium and the European Conference on Foundations of Software Engineering",
      "European Software Engineering Conference held jointly with ACM SIGSOFT International Symposium on Foundations of Software Engineering"
    ] },
    { ccf: "ICTAI", core: "ICTAI", volumeAcronyms: ["TAI"] },          // (until 1995)
    { core: "ISSAC", volumeAcronyms: ["SYMSAC"], also: ["SYMSAC"], names: ["ACM Symposium on Symbolic and Algebraic Computation"] },          // (until 1986)
    { ccf: "RE", core: "RE", volumeAcronyms: ["ICRE"] },          // (the even years until 2000)
    { core: "ETFA", names: ["INRIA/IEEE Symposium on Emerging Technologies and Factory Automation"] },
    { ccf: "FM", core: "FM", volumeAcronyms: ["FME"], names: ["International Symposium of Formal Methods Europe"] },
    { ccf: "ASE", core: "ASE", names: ["IEEE/ACM International Conference on Automated Software Engineering", "ACM/IEEE International Conference on Automated Software Engineering"] },
    // the ACM Digital Library's titles of RECOMB: "Proceedings of the sixth annual international conference on Computational biology"
    { ccf: "RECOMB", core: "RECOMB", names: ["Annual International Conference on Computational Molecular Biology", "International Conference on Computational Molecular Biology"], starts: ["Annual International Conference on Computational"] },
    { ccf: "ISSTA", core: "ISSTA", names: ["International Symposium on Software Testing and Analysis", "ACM SIGSOFT International Symposium on Software Testing and Analysis", "ACM SIGSOFT International Symposium on Software Testing & Analysis"] },
    { ccf: "PLDI", core: "PLDI", names: ["ACM SIGPLAN Conference on Programming Language Design and Implementation"] },
    { ccf: "POPL", core: "POPL", names: ["ACM SIGPLAN-SIGACT Symposium on Principles of Programming Languages", "ACM SIGPLAN Symposium on Principles of Programming Languages", "Symposium on Principles of Programming Languages"] },
    // PODS: CCF writes SIGAI, CORE and the proceedings SIGART
    { ccf: "PODS", names: ["ACM SIGMOD-SIGACT-SIGART Symposium on Principles of Database Systems", "ACM SIGACT-SIGMOD Symposium on Principles of Database Systems", "Symposium on Principles of Database Systems"] },
    { core: "PODS", names: ["ACM SIGMOD-SIGACT-SIGAI Symposium on Principles of Database Systems", "ACM SIGMOD-SIGACT-SIGART Symposium on Principles of Database Systems", "ACM SIGACT-SIGMOD Symposium on Principles of Database Systems", "Symposium on Principles of Database Systems"] },
    { ccf: "OOPSLA", core: "OOPSLA", names: ["ACM SIGPLAN International Conference on Object-Oriented Programming, Systems, Languages, and Applications"] },
    { ccf: "STOC", core: "STOC", names: ["ACM Symposium on Theory of Computing", "ACM SIGACT Symposium on Theory of Computing"] },
    { ccf: "FOCS", core: "FOCS", names: ["IEEE Symposium on Foundations of Computer Science", "Annual Symposium on Foundations of Computer Science"], starts: ["Foundations of Computer Science Proceedings Annual Symposium on"] },
    // (since 2024 ACM prints the proceedings as "Special Interest Group on Computer Graphics and Interactive Techniques Conference" — "Conference Papers" is the main track, "Courses", "Posters" … are not)
    { ccf: "SIGGRAPH", core: "SIGGRAPH", names: ["ACM SIGGRAPH Conference", "International Conference on Computer Graphics and Interactive Techniques", "Special Interest Group on Computer Graphics and Interactive Techniques Conference", "Special Interest Group on Computer Graphics and Interactive Techniques Conference Conference Papers"],
      starts: ["Special Interest Group on Computer Graphics and"] },

    // ---- rows whose official PDF text has a typo or a stray word (kept verbatim in data/):
    //      give the correct spelling so Scholar's strings still match
    { ccf: "Euro-Par", core: "EuroPar", names: ["European Conference on Parallel and Distributed Computing", "Euro-Par", "European Conference on Parallel Processing", "International Euro-Par Conference on Parallel Processing"] },
    { ccf: "MoDELS", names: ["ACM/IEEE International Conference on Model Driven Engineering Languages and Systems"] },
    { ccf: "PG", names: ["Pacific Conference on Computer Graphics and Applications", "Pacific Graphics"] },
    { ccf: "PASTE", names: ["ACM SIGPLAN-SIGSOFT Workshop on Program Analysis for Software Tools and Engineering"] },
    { ccf: "HotStorage", names: ["Hot Topics in Storage and File Systems", "USENIX Workshop on Hot Topics in Storage and File Systems"] },
    { ccf: "SAC", core: "SAC", noBareAcronym: true, names: ["Selected Areas in Cryptography"] },
    // Read with scripts/journal-names.mjs, which puts every journal's name to the matcher. (The IEEE's magazines, the ACM's newsletters, and journals beside the conference of their subject:
    // LREC, ICCAM, ICAIL, FIE, AROB, ICMLA, RECOMB; the sister journals "… : X", which are journals of their own; journals whose name is that of a listed one in another order)
    { periodicals: ["IEEE MultiMedia", "IEEE Security & Privacy", "IEEE Intelligent Systems", "IEEE Cloud Computing", "SIGSPATIAL Special", "ACM SIGSPATIAL Special",
      "Language Resources and Evaluation", "Computational and Applied Mathematics", "Artificial Intelligence and Law", "Frontiers in Education", "Artificial Life and Robotics", "Machine Learning with Applications", "Computational Molecular Biology",
      "Expert Systems with Applications: X", "Computers & Graphics: X", "Journal of Biomedical Informatics: X", "Journal of Health and Biomedical Informatics", "Journal on Internet of Things", "Services Transactions on Services Computing",
      "Knowledge Management: An International Journal", "Innovative Applications of AI", "AI Systems Engineering", "Science Time", "REGION"] },
    { issued: ["SPIN", "eScience", "Comma", "EMAS", "COMPASS", "Performance"] },
    // (the ACM's Transactions on Computing for Healthcare is "HEALTH" for short; "Health" is a journal)
    { ccf: "HEALTH", kind: "J", noBareAcronym: true, names: ["ACM Trans. Comput. Healthcare"] },
    // ("PLOS ONE", "PLOS Biology": the Public Library of Science's journals, not the workshop held with SOSP)
    { core: "PLOS", noBareAcronym: true },
    // venues that are, or were, workshops by name, where the list gives the name of today (a string that says "Workshop" is a track at a venue unless it is the venue's own name):
    // `former` names are found by name like any other, but are not the venue's wording otherwise — its "conference" is not a clash with them
    { ccf: "SLT", former: ["IEEE Spoken Language Technology Workshop", "Spoken Language Technology Workshop"] },
    { ccf: "VMCAI", core: "VMCAI", former: ["International Workshop on Verification, Model Checking, and Abstract Interpretation"] },
    { ccf: "SPIN", former: ["International Workshop on Model Checking Software"] },
    { ccf: "CSL", core: "CSL", former: ["International Workshop on Computer Science Logic"] },
    { ccf: "HSCC", former: ["International Workshop on Hybrid Systems: Computation and Control"] },
    // (since 2018 the papers of CHES are printed in a journal of its own, and since 2017 those of Fast Software Encryption: the proceedings of the two, as PVLDB is VLDB's)
    { ccf: "CHES", core: "CHES", names: ["IACR Transactions on Cryptographic Hardware and Embedded Systems", "Transactions on Cryptographic Hardware and Embedded Systems"] },
    { ccf: "FSE", ccfTier: "B", core: "FSE", coreRank: "B", names: ["IACR Transactions on Symmetric Cryptology"] },
    { ccf: "CHES", former: ["International Workshop on Cryptographic Hardware and Embedded Systems"] },
    { ccf: "RAID", core: "RAID", former: ["International Workshop on Recent Advances in Intrusion Detection"] },
    { ccf: "MSR", core: "MSR", former: ["International Workshop on Mining Software Repositories"] },
    { ccf: "FSE", ccfTier: "B", former: ["International Workshop on Fast Software Encryption"] },
    { ccf: "PKC", core: "PKC", former: ["International Workshop on Public Key Cryptography", "IACR International Workshop on Public Key Cryptography", "International Workshop on Practice and Theory in Public Key Cryptography"] },
    { ccf: "ICMR", core: "ICMR", former: ["ACM SIGMM International Workshop on Multimedia Information Retrieval"] },
    { core: "CHASE", former: ["International Workshop on Cooperative and Human Aspects of Software Engineering"] },
    { core: "INLG", former: ["International Workshop on Natural Language Generation"] },
    { core: "SSBSE", former: ["International Workshop on Search-Based Software Engineering"] },
    { core: "RSP", former: ["IEEE International Workshop on Rapid System Prototyping"] },
    { core: "HCOMP", former: ["Human Computation Workshop"] },
    { ccf: "PEPM", core: "PEPM", former: ["ACM SIGPLAN Workshop on Partial Evaluation and Semantics-Based Program Manipulation"] },
    { core: "MISE", former: ["International Workshop on Modeling in Software Engineering"] },
    // WACV was the IEEE Workshop on Applications of Computer Vision (CORE still lists that name); it is the Winter Conference, and its workshops are WACVW.
    // (ICML's first decade, "International Workshop on Machine Learning", is not an alias: a title that generic is every sponsor's workshop, and ICML is A*)
    { core: "WACV", renamed: true, exact: ["IEEE/CVF Winter Conference on Applications of Computer Vision", "IEEE Winter Conference on Applications of Computer Vision", "Winter Conference on Applications of Computer Vision"] },          // (exact: the list view's cut "… Applications of Computer …" is the conference or its workshops)
    // names the lists do not give (found by running the names of the 9,000 most-cited conferences and journals of OpenAlex through the matcher)
    { core: "HCW", names: ["Heterogeneous Computing Workshop"] },
    { core: "IECON", names: ["International Conference on Industrial Electronics, Control and Instrumentation"], literal: ["Annual Conference of IEEE Industrial Electronics"] },
    { core: "ISORC", names: ["IEEE International Symposium on Object/Component/Service-Oriented Real-Time Distributed Computing", "IEEE International Symposium on Object and Component-Oriented Real-Time Distributed Computing", "IEEE International Symposium on Object-Oriented Real-Time Distributed Computing"] },
    { core: "VizSec", former: ["Workshop on Visualization for Computer Security"] },
    { core: "HealthCom", former: ["International Workshop on Enterprise Networking and Computing in Healthcare Industry"] },
    { core: "QoMEX", former: ["International Workshop on Quality of Multimedia Experience"] },
    // earlier or sponsor-carrying names Scholar prints (the lists give the current ones)
    { ccf: "SPAA", core: "SPAA", names: ["ACM Symposium on Parallel Algorithms and Architectures", "Symposium on Parallel Algorithms and Architectures"] },
    // PETS was the International Workshop on Privacy Enhancing Technologies (CORE's note says "of"; the proceedings say "on")
    { ccf: "PETS", core: "PETS", volumeAcronyms: ["PET"], names: ["International Workshop on Privacy Enhancing Technologies"] },
    { core: "IPEC", volumeAcronyms: ["IWPEC"] },          // (International Workshop on Parameterized and Exact Computation, until 2009)
    { ccf: "CP", core: "CP", volumeAcronyms: ["PPCP"] },          // (the workshop of 1993 and 1994)
    { ccf: "SenSys", names: ["ACM Conference on Embedded Network Sensor Systems", "ACM International Conference on Embedded Networked Sensor Systems", "International Conference on Embedded Networked Sensor Systems"] },
    { ccf: "CoNEXT", core: "CoNEXT", names: ["ACM CoNEXT Conference", "CoNEXT Conference"] },
    { ccf: "SECON", core: "SECON", names: ["IEEE Communications Society Conference on Sensor, Mesh and Ad Hoc Communications and Networks", "Sensor, Mesh and Ad Hoc Communications and Networks"] },
    { core: "SIGCSE", names: ["ACM Technical Symposium on Computer Science Education", "SIGCSE Technical Symposium on Computer Science Education", "ACM SIGCSE Technical Symposium on Computer Science Education", "Technical Symposium on Computer Science Education", "ACM Technical Symposium on Computing Science Education"] },
    { core: "SIGdial", names: ["SIGdial Meeting on Discourse and Dialogue", "Annual SIGdial Meeting on Discourse and Dialogue", "Annual Meeting of the Special Interest Group on Discourse and Dialogue",
      "SIGdial Workshop on Discourse and Dialogue", "SIGdial Workshop of Discourse and Dialogue"] },          // (its name until 2008)
    // ASSETS was the International ACM Conference on Assistive Technologies (1994–2004)
    { ccf: "ASSETS", core: "ASSETS", names: ["International ACM Conference on Assistive Technologies", "ACM Conference on Assistive Technologies", "ACM SIGACCESS Conference on Computers and Accessibility"] },
    { ccf: "ACISP", names: ["Australasian Conference on Information Security and Privacy"] },
    { ccf: "CT-RSA", core: "CT-RSA", names: ["Cryptographers' Track at the RSA Conference", "Cryptographers' Track at RSA Conference"] },
    // AsiaCCS was the ACM Symposium on Information, Computer and Communications Security (ASIACCS 2006–2010)
    { ccf: "AsiaCCS", core: "AsiaCCS", names: ["ACM Symposium on Information, Computer and Communications Security"] },
    { ccf: "P2P", names: ["IEEE International Conference on Peer-to-Peer Computing", "IEEE International Conference on P2P Computing"] },

    // ---- names Scholar prints that the lists word differently: older or inverted names, singular or plural, a sponsor the list leaves out
    //      (found with the real-profile corpus and the alternate titles OpenAlex files under each conference)
    { core: "JELIA", names: ["European Conference on Logics in Artificial Intelligence", "Joint European Conference on Logics in Artificial Intelligence"] },
    // (joint proceedings, and the title that says "Applications" where CORE says "Application")
    { ccf: "DSN", core: "DSN", names: ["International Conference on Dependable Systems and Networks With FTCS and DCC"] },
    { ccf: "ICCAD", core: "ICCAD", names: ["International Conference on Computer-Aided Design. Digest of Technical Papers"] },
    { core: "ACII", names: ["Humaine Association Conference on Affective Computing and Intelligent Interaction"] },          // (2013's name)
    { core: "CARDIS", names: ["International Conference on Smart Card Research and Advanced Applications", "Smart Card Research and Advanced Applications"] },
    { core: "AIME", names: ["Conference on Artificial Intelligence in Medicine in Europe", "Artificial Intelligence in Medicine in Europe"] },
    // (HiPC was the IEEE's "International Conference on High Performance Computing" before "Data and Analytics" came: with the IEEE only, and not cut off — the bare name is other events', its cut HPCC's)
    { ccf: "HiPC", uncut: ["IEEE International Conference on High Performance Computing"], literal: [{ name: "International Conference on High Performance Computing", before: 2015 }] },
    // (CORE's name begins with its sponsor, ACIS, which is no sponsor to drop: ICIS's is "IEEE/ACIS International Conference on Computer and Information Science")
    { core: "SERA", names: ["International Conference on Software Engineering Research, Management and Applications", "Software Engineering Research, Management and Applications"] },
    { core: "Coordination", names: ["International Conference on Coordination Languages and Models", "Coordination Languages and Models"] },
    { core: "IEEE-IV", names: ["IEEE Intelligent Vehicles Symposium", "Intelligent Vehicles Symposium"], exact: ["Intelligent Vehicle Symposium"] },
    // RTAS before 2003 (the Real-Time and Embedded Technology and Applications Symposium of today)
    { ccf: "RTAS", core: "RTAS", names: ["IEEE Real-Time Technology and Applications Symposium", "Real-Time Technology and Applications Symposium"] },
    { core: "DSD", names: ["Euromicro Conference on Digital System Design", "Euromicro Symposium on Digital System Design"] },
    { ccf: "PAM", core: "PAM", names: ["Passive and Active Network Measurement", "International Conference on Passive and Active Network Measurement"] },
    // IFIP is part of what these say: without it they are any conference on Human-Computer Interaction (HCI International)
    { ccf: "INTERACT", core: "Interact", fullOnly: ["IFIP Conference on Human-Computer Interaction", "IFIP TC13 Conference on Human-Computer Interaction", "IFIP International Conference on Human-Computer Interaction", "IFIP TC13 International Conference on Human-Computer Interaction"] },
    // the cut-off "Proceedings of the International Conference for High Performance Computing …" (the full name goes on with ", Networking, Storage and Analysis")
    { ccf: "SC", core: "SC", starts: ["International Conference for High Performance Computing"] },
    { ccf: "WCNC", core: "WCNC", names: ["IEEE Wireless Communication and Networking Conference"] },
    { core: "SPLC", names: ["International Software Product Line Conference"], exact: ["International Systems and Software Product Line Conference", "ACM International Systems and Software Product Line Conference"],          // (exact: its cut "… Systems and Software …" is SSV's, not SPLC's — "… Systems and Software Product …" is not)
      starts: ["ACM Conference on Systems and Software Product", "ACM International Systems and Software Product", "International Systems and Software Product", "Systems and Software Product"] },
    // ICER was a workshop (CORE's name) until 2013
    { core: "ICER", names: ["International Computing Education Research Conference", "ACM Conference on International Computing Education Research", "ACM Conference on Computing Education Research"] },
    { core: "ACE", names: ["International Conference on Advances in Computer Entertainment Technology"] },
    { core: "SERVICES", exact: ["IEEE World Congress on Services"] },          // (exact: the cut "IEEE World Congress on …" is as much the Congress on Computational Intelligence's)
    { core: "IOLTS", names: ["IEEE International On-Line Testing Symposium", "International On-Line Testing Symposium", "IEEE International Symposium on On-Line Testing"] },
    { core: "TEI", names: ["International Conference on Tangible and Embedded Interaction", "Conference on Tangible and Embedded Interaction"] },
    // ESEM before 2007 (ISESE)
    { ccf: "ESEM", core: "ESEM", names: ["International Symposium on Empirical Software Engineering"], also: ["ISESE"] },
    // PROFES until 2011 said "Software Development and Process Improvement"; ACM prints Internetware's title twice ("… Symposium on Internetware on Internetware")
    { core: "PROFES", names: ["International Conference on Product Focused Software Development and Process Improvement"] },
    { core: "ESOP", names: ["European Symposium on Programming Languages and Systems"] },          // (Springer's series title "Programming Languages and Systems" with the symposium's: how Scholar prints ESOP's volumes — two real lines — as it prints APLAS)
    { ccf: "Internetware", names: ["Asia-Pacific Symposium on Internetware on Internetware"] },
    // CCF's name is the one MobiHoc had until 2005 ("Theory, Algorithmic Foundations, and Protocol Design for Mobile Networks and Mobile Computing"); every print says what CORE says
    { ccf: "MobiHoc", core: "MOBIHOC", names: ["ACM International Symposium on Mobile Ad Hoc Networking and Computing", "ACM Symposium on Mobile Ad Hoc Networking and Computing"] },
    { ccf: "CCGRID", core: "CCGRID", names: ["IEEE/ACM International Symposium on Cluster Computing and the Grid", "IEEE International Symposium on Cluster Computing and the Grid", "IEEE/ACM International Symposium on Cluster, Cloud and Internet Computing", "IEEE International Symposium on Cluster, Cloud and Internet Computing"] },
    { core: "COG", names: ["IEEE Conference on Games"], also: ["CIG"] },          // (not its names as CIG: "Computational Intelligence and …" cut off is CIDM's start too)
    { core: "HealthCom", names: ["IEEE International Conference on e-Health Networking, Applications and Services", "IEEE International Conference on E-health Networking, Application & Services"] },
    // (CORE's name has "Model" and "Telecommunications"; the IEEE's prints say "Modeling" or "Modelling" — and a cut "Symposium on Modelling, Analysis and Simulation of …" is not MSWiM, a conference)
    { ccf: "MASCOTS", core: "MASCOTS", names: ["IEEE International Symposium on Modeling, Analysis and Simulation of Computer and Telecommunication Systems", "IEEE International Symposium on Modelling, Analysis and Simulation of Computer and Telecommunication Systems", "IEEE/ACM International Symposium on Modeling, Analysis and Simulation of Computer and Telecommunication Systems", "International Symposium on Modelling, Analysis and Simulation of Computer and Telecommunication Systems", "International Symposium on Modeling, Analysis and Simulation of Computer and Telecommunications Systems"] },
    // the lists word these differently (CCF: the old or the new name, the SIG's own name); the names are each list's own, now on both rows
    { ccf: "GLOBECOM", core: "GLOBECOM", names: ["IEEE Global Communications Conference", "IEEE Global Telecommunications Conference"] },
    { ccf: "FORTE", core: "FORTE", names: ["International Conference on Formal Techniques for Distributed Objects, Components, and Systems", "IFIP Joint International Conference on Formal Description Techniques and Protocol Specification, Testing, And Verification"] },
    { ccf: "APWeb", core: "APWEB", names: ["Asia Pacific Web Conference", "Asia-Pacific Web and Web-Age Information Management Joint International Conference on Web and Big Data"] },
    { ccf: "SIGSPATIAL", core: "SIGSPATIAL", names: ["ACM SIGSPATIAL International Conference on Advances in Geographic Information Systems", "ACM International Conference on Advances in Geographic Information Systems"] },
    { ccf: "MEMOCODE", core: "MEMOCODE", names: ["ACM/IEEE International Conference on Formal Methods and Models for System Design", "ACM/IEEE International Conference on Formal Methods and Models for Codesign"] },
    { ccf: "MASS", core: "MASS", names: ["IEEE International Conference on Mobile Ad-Hoc and Smart Systems", "IEEE International Conference on Mobile Ad Hoc and Smart Systems"] },
    { core: "KES", names: ["International Conference on Knowledge-Based Intelligent Engineering Systems and Allied Technologies"] },
    { ccf: "CODES+ISSS", names: ["IEEE/ACM/IFIP International Conference on Hardware/Software Codesign and System Synthesis", "International Conference on Hardware/Software Codesign and System Synthesis"] },
    { core: "ISADS", names: ["International Symposium on Autonomous Decentralized System"] },
    // CCF's "Computer Graphics Processing" and "Architectures" are the PDF's words; the conferences say "Computer Graphics" and "Compilers, Architecture, and Synthesis"
    { ccf: "CAD/Graphics", names: ["International Conference on Computer-Aided Design and Computer Graphics", "IEEE International Conference on Computer-Aided Design and Computer Graphics"] },
    { ccf: "CASES", names: ["International Conference on Compilers, Architecture, and Synthesis for Embedded Systems"] },
    { ccf: "NAS", names: ["International Conference on Networking, Architecture, and Storage", "IEEE International Conference on Networking, Architecture and Storage"] },
    { core: "ISDA", names: ["International Conference on Intelligent Systems Design and Applications"] },
    { ccf: "IJCB", core: "IJCB", names: ["IEEE International Joint Conference on Biometrics"] },
    { ccf: "COMPSAC", core: "COMPSAC", names: ["IEEE Annual Computers, Software, and Applications Conference", "IEEE International Computer Software and Applications Conference"] },
    { ccf: "ICCD", core: "ICCD", names: ["IEEE International Conference on Computer Design: VLSI in Computers and Processors", "International Conference on Computer Design: VLSI in Computers and Processors"] },
    { core: "BSN", names: ["IEEE International Conference on Wearable and Implantable Body Sensor Networks", "International Workshop on Wearable and Implantable Body Sensor Networks"] },
    { core: "WETICE", names: ["IEEE International Conference on Enabling Technologies: Infrastructure for Collaborative Enterprises", "IEEE International Workshops on Enabling Technologies: Infrastructure for Collaborative Enterprises"] },
    { core: "COMPASS", names: ["ACM SIGCAS Conference on Computing and Sustainable Societies", "ACM SIGCAS/SIGCHI Conference on Computing and Sustainable Societies"] },
    { core: "SNPD", names: ["ACIS International Winter Conference on Software Engineering, Artificial Intelligence, Networking and Parallel/Distributed Computing", "ACIS International Conference on Software Engineering, Artificial Intelligence, Networking and Parallel/Distributed Computing"] },
    { core: "IE", names: ["IET International Conference on Intelligent Environments"] },
    { ccf: "EuroVis", core: "EuroVis", names: ["EG/VGTC Conference on Visualization", "Eurographics/IEEE VGTC Conference on Visualization", "Eurographics/IEEE-VGTC Symposium on Visualization"] },
    { core: "EUSFLAT", names: ["Conference of the European Society for Fuzzy Logic and Technology"] },
    { core: "DCOSS", names: ["International Conference on Distributed Computing in Smart Systems and the Internet of Things", "IEEE International Conference on Distributed Computing in Smart Systems and the Internet of Things", "International Conference on Distributed Computing in Sensor Systems"] },
    { core: "VLSI-SOC", names: ["IFIP International Conference on Very Large Scale Integration", "IEEE/IFIP International Conference on VLSI and System-on-Chip", "IFIP International Conference on VLSI and System-on-Chip"] },
    { core: "HPC Asia", names: ["International Conference on High Performance Computing in Asia-Pacific Region", "International Conference on High Performance Computing in the Asia-Pacific Region"] },
    { core: "VizSec", names: ["IEEE Symposium on Visualization for Cyber Security"] },
    // (the numbering of venues whose names, or the start of them, other events share — see `edition` above; each checked against the venue's lines that carry its acronym)
    { ccf: "ICSE", core: "ICSE", edition: [2017, 39] },
    { ccf: "ICPR", core: "ICPR", edition: [2016, 23, 2] },
    { ccf: "COLING", core: "COLING", edition: [2018, 27, 2] },
    { ccf: "ICCCN", core: "ICCCN", edition: [2007, 16] },
    { ccf: "MASCOTS", core: "MASCOTS", edition: [2003, 11] },
    { ccf: "SIGIR", core: "SIGIR", edition: [2019, 42] },
    { ccf: "INFOCOM", core: "INFOCOM", edition: [2012, 31] },
    { ccf: "DSN", core: "DSN", edition: [2011, 41] },
    { ccf: "SIGGRAPH", core: "SIGGRAPH", edition: [2008, 35] },
    { ccf: "ICICS", core: "ICICS", edition: [2022, 24] },
    { ccf: "PERCOM", core: "PERCOM", edition: [2016, 14] },
    { core: "FedCSIS", edition: [2024, 19] },
    { core: "ICMLA", edition: [2018, 17] },
    { core: "CIT", edition: [2015, 15] },
    { core: "BPM", edition: [2020, 18] },
    { core: "IEA/AIE", edition: [2018, 31] },
    { core: "TrustBus", edition: [2023, 20] },
    { core: "PEMWN", edition: [2022, 11] },
    // (2026-11-04, from the cut-line measurement: a cut line whose visible words begin one of these names, with an edition the venue cannot have held that year — "Proceedings
    // of the 2018 10th International Conference on Machine Learning and …" is ICMLC, not ICML's 35th. Each numbering is the venue's own lines' in test/fixtures/real-titles.txt
    // (ICML 2005 22nd … 2009 26th, RECOMB 1997 1st … 2004 8th, ICIG 2009 5th / 2011 6th / 2013 7th, HPCC 2008 10th … 2021 23rd, CSCloud 2015 2nd … 2025 12th, IEEE IS 2006 3rd … 2012 6th,
    // ISDA 2007 7th / 2009 9th, ICARCV 2006 9th … 2022 17th, IWQoS 2010 18th … 2025 33rd) or, with no line there, the venue's own proceedings (SLT 2018 the 7th; ICFHR 2020 the 17th;
    // ICCE 2020 the 28th; EDM 2023 the 16th; CICM 2017 the 10th). Left out: CORE's ICCSA, an acronym two of its rows share.)
    { ccf: "ICML", core: "ICML", edition: [2008, 25] },
    { ccf: "RECOMB", core: "RECOMB", edition: [1997, 1] },
    { ccf: "ICIG", edition: [2011, 6, 2] },
    { ccf: "HPCC", core: "HPCC", edition: [2008, 10, 1, 2008] },          // (its second was in 2006 and its third in 2007)
    { ccf: "CSCloud", edition: [2015, 2] },
    { core: "IEEE IS", edition: [2006, 3, 2] },
    { core: "ISDA", edition: [2009, 9] },
    { core: "ICARCV", edition: [2006, 9, 2] },
    { ccf: "IWQoS", core: "IWQoS", edition: [2010, 18] },
    { ccf: "SLT", edition: [2018, 7, 2] },
    { core: "ICFHR", edition: [2020, 17, 2] },
    { core: "ICCE", edition: [2020, 28] },
    { core: "EDM", edition: [2023, 16] },
    { core: "CICM", edition: [2017, 10] },
    // (2026-11-05, the same measurement again: MMSys's own lines, "Proceedings of the 9th ACM Multimedia Systems Conference, …, 2018"; Inscrypt's, SECRYPT's and ICRA's own pages —
    // Inscrypt 2024 the 20th, SECRYPT 2022 the 19th. "2024 17th International Conference on Information Security and Cryptology" is Turkey's ISCTürkiye, "2022 15th
    // International Conference on Information Security and Cryptography" its 2022 edition, "2019 4th International Conference on Multimedia Systems and Signal Processing" no MMSys)
    { core: "MMSys", edition: [2018, 9] },
    { ccf: "Inscrypt", edition: [2024, 20] },
    { core: "SECRYPT", edition: [2022, 19] },
    { core: "WiMob", edition: [2015, 11] },          // (2026-11-12, a reviewer's find: "2015 IEEE 16th Annual Wireless and …" is WAMICON's 16th, unlisted; WiMob held its 11th in 2015)
    { ccf: "ICRA", core: "ICRA", edition: [2009, 26] },          // (the 12th in 1995 and the 26th in 2009, both at Kobe, the 41st at Yokohama in 2024: "2024 IEEE 3rd International Conference on Robotics, Automation, Artificial-Intelligence and Internet-of-Things" is RAAICON)
    // (2026-11-04, from the same measurement: the shared starts that a cut line ends inside, read as the one listed venue they begin)
    { core: "CIDM", reach: "mining" },          // ("… Conference on Computational Intelligence in Data …": ICCIDS)
    { core: "IEEE CIFEr", reach: "financial" },          // ("… Conference on Computational Intelligence for …": CIMSA, CIVEMSA …)
    { core: "IoTBDS", reach: "big" },          // ("… Conference on Internet of Things …": iThings, the IEEE's joint events)
    { core: "CLOSER", reach: "services" },          // ("… Conference on Cloud Computing and …": "… and Internet of Things", "… and Big Data")
    { core: "ICOCI", reach: "informatics" },          // ("… Conference on Computing and …": "… and Artificial Intelligence", "… and Pattern Recognition")
    { core: "WADS", reach: "structures" },          // ("… Conference on Algorithms, Data …": "… Data Mining, and Information Technology")
    { core: "ICMLA", reach: "applications" },          // ("… Conference on Machine Learning and …": "… and Soft Computing", "… and Machine Intelligence")
    { core: "AROB", reach: "life" },          // ("… Symposium on Artificial …")
    { core: "FedCSIS", reach: "federated" },          // ("… International Conference on Computer Science and …")
    { core: "LATA", reach: "automata" },          // ("… Conference on Language, Art and …")
    { ccf: "WCNC", core: "WCNC", reach: "networking" },          // ("… Conference on Wireless Communication …")
    { core: "ICCSA", reach: "its" },          // (both rows: "… Conference on Computational Science and …" is the IEEE's CSE too — "Its" tells ICCSA's —, "… on Communication …" many)
    // (2026-11-05, the measurement's next round: each a start an unlisted event's whole title begins, in test/fixtures/real-titles.txt)
    { core: "IEEE CISDA", reach: ["defence", "defense"] },          // ("… Conference on Computational Intelligence and Security …": CIS)
    { core: "SNPD", reach: "acis" },          // ("… Conference on Software Engineering and Artificial …": SEAI; each of SNPD's own lines names its sponsor, ACIS, before the cut)
    { ccf: "ISMB", core: "ISMB", reach: "molecular" },          // ("… Conference on Intelligent Systems for …": ICISCoIS)
    { core: "WACV", reach: "computer" },          // ("… Symposium on Applications of …": of Ferroelectrics)
    { ccf: "SIGMOD", core: "SIGMOD", reach: "data" },          // ("… Conference on Management …": "… Management, Economics and Social Development")
    { core: "ICEC", reach: ["commerce", "entertainment"] },          // (both rows, each by its own word: "… Conference on Electronic …" is "… Electronic Information Technology …" too)
    { core: "ASONAM", reach: "networks" },          // ("… Conference on Advances in Social …": "… Social Sciences and Sustainable Development")
    { core: "CAIN", reach: "engineering" },          // ("… Conference on AI …": "… AI Foundation Models and Software Engineering")
    { core: "IEEE CIMSIVP", reach: "signal" },          // ("… Conference on Computational Intelligence and Multimedia …": ICCIMA)
    { core: "AIME", reach: "medicine" },          // ("… Conference on Artificial Intelligence …": the IEEE's "… Applications" of 1988)
    // (names the lists lack: ACM's proceedings title of PACT leaves out "Techniques"; the IEEE's of MASCOTS says "Computers")
    { ccf: "PACT", core: "PACT", names: ["International Conference on Parallel Architectures and Compilation"] },
    { ccf: "MASCOTS", core: "MASCOTS", names: ["International Symposium on Modeling, Analysis and Simulation of Computers and Telecommunication Systems"] },
    // (second volumes of posters, panels, workshops and demos — see `trackVolume` above)
    { core: "SIGCSE", trackVolume: true },
    { core: "ITiCSE", trackVolume: true },
    { core: "ICER", trackVolume: true },
    { core: "SPLC", trackVolume: true },
    // (ACM titles PPDP's proceedings "… ACM SIGPLAN conference on Principles and practice of declarative programming", a sponsor CORE's name leaves out: without it a cut
    // "… ACM SIGPLAN conference on Principles and practice of …" — PPDP's — saw only CCF's PPoPP, the one venue of either list that names ACM SIGPLAN)
    { core: "PPDP", names: ["ACM SIGPLAN Conference on Principles and Practice of Declarative Programming", "ACM SIGPLAN International Symposium on Principles and Practice of Declarative Programming"] },
    { core: "Broadnets", names: ["International Conference on Broadband Networks", "International Conference on Broadband Communications, Networks and Systems"] },
    { ccf: "ANCS", names: ["ACM/IEEE Symposium on Architectures for Networking and Communications Systems"] },
    { core: "ICSoft", names: ["International Conference on Software Technologies", "International Joint Conference on Software Technologies"] },

    // (2026-12-23: the names venues had, as CORE's own notes in brackets give them — "(previously TPHOLs, changed in 2009)", "(was ECDL until 2010)" —, spelled out. Not taken: venues made of several others
    // (CNSM of DSOM "and related workshops", EMAS, ICIDS, ACE's DIMEA), and names that are another event's today: ICOIN still meets beside AINA, "International Conference on Cloud Computing" is CLOUD)
    { core: "DISC", abbrs: ["WDAG"], former: ["International Workshop on Distributed Algorithms"] },
    { ccf: "ICPC", core: "ICPC", abbrs: ["IWPC"], former: ["International Workshop on Program Comprehension", "IEEE Workshop on Program Comprehension"] },
    { ccf: "INTERSPEECH", core: "Interspeech", abbrs: ["ICSLP", "EUROSPEECH"], exact: ["International Conference on Spoken Language Processing", "European Conference on Speech Communication and Technology"] },
    { ccf: "MoDELS", core: "MODELS", names: ["International Conference on the Unified Modeling Language"] },
    { core: "EWSN", names: ["European Conference on Wireless Sensor Networks"], former: ["European Workshop on Wireless Sensor Networks"] },
    { ccf: "ICSSP", core: "ICSSP", names: ["International Conference on Software Process"] },
    { ccf: "SSE", core: "IEEE SSE", fullOnly: ["IEEE International Conference on Services Computing"] },          // (with the IEEE only: Springer's SCC, since 2018, is the services federation's own, as its CLOUD is)
    { core: "IPEC", abbrs: ["IWPEC"], former: ["International Workshop on Parameterized and Exact Computation"] },
    { core: "ITP", abbrs: ["TPHOLs"], names: ["International Conference on Theorem Proving in Higher Order Logics"] },
    { ccf: "PacificVis", core: "PacificVis", names: ["Asia-Pacific Symposium on Visualization", "International Asia-Pacific Symposium on Visualization"] },
    { core: "PADS", former: ["Workshop on Parallel and Distributed Simulation"] },
    { core: "PRIMA", former: ["Pacific Rim International Workshop on Multi-Agents"] },
    { ccf: "RV", core: "RV", former: ["International Workshop on Runtime Verification"] },
    { core: "TPDL", abbrs: ["ECDL"], names: ["European Conference on Research and Advanced Technology for Digital Libraries", "European Conference on Digital Libraries"] },
    { core: "VL/HCC", names: ["IEEE Symposium on Visual Languages"], former: ["IEEE Workshop on Visual Languages"] },
    { core: "ABZ", volumeAcronyms: ["ZB"], names: ["International Conference of B and Z Users"] },
    { core: "AofA", names: ["International Conference on Analysis of Algorithms"] },
    { core: "ArtsIT", names: ["International Conference on Arts and Technology"] },
    { core: "ATC", names: ["International Conference on Autonomic and Trusted Computing"] },
    { core: "CIAC", names: ["Italian Conference on Algorithms and Complexity"] },
    { core: "COG", exact: ["IEEE Conference on Computational Intelligence and Games", "IEEE Symposium on Computational Intelligence and Games"] },
    { core: "CSEET", names: ["Conference on Software Engineering Education"] },
    { core: "CW", names: ["International Symposium on Cyberworlds"] },
    { core: "ECDG", names: ["European Conference on e-Government"] },
    { core: "GPC", names: ["International Conference on Grid and Pervasive Computing"] },
    { core: "HealthCom", former: ["International Workshop on Enterprise Networking and Computing in Health Care Industry"] },
    { core: "IES", former: ["Australia-Japan Joint Workshop on Intelligent and Evolutionary Systems"] },
    { core: "IJCRS (was RSCTC)", abbrs: ["RSCTC"], names: ["International Conference on Rough Sets and Current Trends in Computing"] },
    { core: "ISGC", names: ["International Symposium on Grid Computing"] },
    { core: "MPLR", abbrs: ["PPPJ", "ManLang"], names: ["International Conference on Principles and Practice of Programming in Java", "International Conference on Principles and Practices of Programming on the Java Platform", "International Conference on Managed Languages and Runtimes"] },
    { core: "OPENSYM", names: ["International Symposium on Wikis"], also: ["WikiSym"] },
    { ccf: "QRS", core: "QRS", abbrs: ["QSIC"], names: ["International Conference on Quality Software"] },
    { core: "Qshine", names: ["International Conference on Quality of Service in Heterogeneous Wired/Wireless Networks"] },
    { core: "RAMiCS", abbrs: ["RelMiCS"], names: ["International Conference on Relational Methods in Computer Science"] },
    { ccf: "SACMAT", core: "SACMAT", former: ["ACM Workshop on Role-Based Access Control"] },
    { core: "SoMeT", names: ["International Conference on Software Methods and Tools"] },
    { core: "UC", names: ["International Conference on Unconventional Computation"] },
    // (CCF has it under its old name, CORE under the new one)
    { ccf: "WICSA", core: "ICSA", names: ["Working IEEE/IFIP Conference on Software Architecture", "International Conference on Software Architecture"] },

    // (2026-12-23: the names under which venues began, from the titles of their own volumes: the years they were a workshop, or another "Symposium on". Of two conferences that became one, both, as
    // with AAMAS: ICAPS is AIPS and ECP, SANER is WCRE — whose numbering it goes on with — and CSMR, CODES+ISSS and IH&MMSec have both halves in their names)
    { ccf: "ALT", core: "ALT", former: ["International Workshop on Algorithmic Learning Theory"] },
    { ccf: "ASAP", names: ["International Conference on Application Specific Array Processors"], also: ["ASSAP"] },
    { ccf: "AVI", core: "AVI", former: ["Workshop on Advanced Visual Interfaces"] },
    { ccf: "CAV", core: "CAV", former: ["International Workshop on Computer Aided Verification"] },
    { ccf: "CODES+ISSS", names: ["International Symposium on Hardware/Software Codesign", "International Symposium on System Synthesis"], former: ["International Workshop on Hardware/Software Codesign", "International Workshop on Hardware/Software Co-Design"] },
    { ccf: "COLT", core: "COLT", former: ["Annual Workshop on Computational Learning Theory"] },
    { ccf: "CP", core: "CP", former: ["International Workshop on Principles and Practice of Constraint Programming"] },
    { ccf: "DAC", core: "DAC", former: ["Design Automation Workshop"] },
    { ccf: "DSN", core: "DSN", names: ["International Symposium on Fault-Tolerant Computing"] },
    { core: "ECMFA", names: ["European Conference on Model Driven Architecture - Foundations and Applications"] },
    { core: "ECRTS", former: ["Euromicro Workshop on Real-Time Systems"] },
    { core: "EKAW", former: ["European Knowledge Acquisition Workshop", "European Workshop on Knowledge Acquisition, Modeling and Management"] },
    { ccf: "EMSOFT", former: ["International Workshop on Embedded Software"] },
    { ccf: "ETS", core: "ETS", former: ["IEEE European Test Workshop"] },
    { ccf: "FCCM", names: ["IEEE Symposium on FPGAs for Custom Computing Machines"], former: ["IEEE Workshop on FPGAs for Custom Computing Machines"] },
    { ccf: "FPL", core: "FPL", former: ["International Workshop on Field-Programmable Logic and Applications"] },
    { ccf: "GROUP", core: "Group", names: ["Conference on Organizational Computing Systems"] },
    { ccf: "ICAPS", core: "ICAPS", names: ["International Conference on Artificial Intelligence Planning Systems", "International Conference on Artificial Intelligence Planning and Scheduling"], exact: ["European Conference on Planning"] },
    { core: "ICER", former: ["International Workshop on Computing Education Research"] },
    { core: "ICFHR", names: ["International Conference on Frontiers in Handwriting Recognition"], former: ["International Workshop on Frontiers in Handwriting Recognition"], also: ["IWFHR"] },
    { core: "IFSA", names: ["International Fuzzy Systems Association World Congress"] },
    { ccf: "IH&MMSec", core: "IH&MMSec", names: ["International Conference on Information Hiding"], former: ["International Workshop on Information Hiding", "ACM Workshop on Multimedia and Security"] },
    { ccf: "ILP", core: "ILP", former: ["International Workshop on Inductive Logic Programming"] },
    { ccf: "IMC", core: "IMC", former: ["ACM SIGCOMM Workshop on Internet Measurement", "ACM SIGCOMM Internet Measurement Workshop"] },
    { ccf: "IROS", core: "IROS", former: ["IEEE/RSJ International Workshop on Intelligent Robots and Systems"] },
    { ccf: "ISLPED", core: "ISLPED", names: ["International Symposium on Low Power Design"] },
    { core: "ISMM", former: ["International Workshop on Memory Management"] },
    { ccf: "ISSTA", core: "ISSTA", names: ["Symposium on Testing, Analysis, and Verification", "Symposium on Software Testing, Analysis, and Verification"] },
    { ccf: "LISA", names: ["Large Installation Systems Administration Conference"], exact: ["Systems Administration Conference"] },
    { core: "MABS", names: ["International Workshop on Multi-Agent-Based Simulation", "International Workshop on Multi-Agent Systems and Agent-Based Simulation"] },
    { ccf: "MICRO", core: "MICRO", former: ["Annual Workshop on Microprogramming", "Annual Workshop on Microprogramming and Microarchitecture"] },
    { ccf: "MobileHCI", core: "MobileHCI", names: ["International Symposium on Human-Computer Interaction with Mobile Devices"] },
    { ccf: "MSWiM", core: "MSWIM", former: ["ACM International Workshop on Modeling, Analysis and Simulation of Wireless and Mobile Systems"] },
    { ccf: "NOSSDAV", core: "NOSSDAV", names: ["International Workshop on Network and Operating Systems Support for Digital Audio and Video"] },
    { ccf: "NSPW", core: "NSPW", names: ["Workshop on New Security Paradigms"] },
    { ccf: "PAM", core: "PAM", former: ["Passive and Active Measurement Workshop", "International Workshop on Passive and Active Network Measurement"] },
    { core: "PRDC", names: ["Pacific Rim International Symposium on Fault-Tolerant Systems"] },
    { ccf: "SAC", core: "SAC", former: ["International Workshop on Selected Areas in Cryptography"] },
    { ccf: "SANER", core: "SANER", names: ["Working Conference on Reverse Engineering", "European Conference on Software Maintenance and Reengineering", "IEEE Conference on Software Maintenance, Reengineering, and Reverse Engineering"], also: ["WCRE", "CSMR"] },
    { core: "SEA", former: ["International Workshop on Experimental and Efficient Algorithms", "International Workshop on Experimental Algorithms"] },
    { ccf: "SIGSPATIAL", core: "SIGSPATIAL", former: ["ACM Workshop on Advances in Geographic Information Systems", "ACM International Workshop on Advances in Geographic Information Systems"] },
    { core: "SPIRE", former: ["South American Workshop on String Processing"] },
    { ccf: "SSDBM", core: "SSDBM", names: ["International Conference on Statistical and Scientific Database Management"] },
    { ccf: "SSTD", core: "SSTD", names: ["International Symposium on Large Spatial Databases", "International Symposium on Spatial Databases"] },
    { core: "TACAS", former: ["International Workshop on Tools and Algorithms for the Construction and Analysis of Systems"] },
    { ccf: "UbiComp", names: ["International Symposium on Handheld and Ubiquitous Computing"] },
    { ccf: "UIST", core: "UIST", names: ["ACM SIGGRAPH Symposium on User Interface Software"] },
    { ccf: "WINE", former: ["International Workshop on Internet and Network Economics"] },

    // (2026-12-23: the names Springer gives the conferences of its volumes, which Scholar prints for their papers, where the lists word them another way: scripts/links/names.mjs. Not taken: names that
    // are another event's too — "International Conference on Extended Reality" is XR Salento more often than ICXR)
    { core: "AAIM", names: ["International Conference on Algorithmic Applications in Management"] },
    { core: "ABZ", names: ["International Conference on Rigorous State-Based Methods", "International Conference on Abstract State Machines, Alloy, B, TLA, VDM, and Z"] },
    { core: "ADBIS", names: ["European Conference on Advances in Databases and Information Systems", "East European Conference on Advances in Databases and Information Systems"] },
    { core: "Algosensors", names: ["International Symposium on Algorithms and Experiments for Wireless Sensor Networks", "International Symposium on Algorithms and Experiments for Sensor Systems, Wireless Networks and Distributed Robotics"], former: ["International Workshop on Algorithmic Aspects of Wireless Sensor Networks"] },
    { ccf: "APPT", names: ["International Symposium on Advanced Parallel Processing Technologies"], former: ["International Workshop on Advanced Parallel Processing Technologies"] },
    { ccf: "BlockSys", names: ["International Conference on Blockchain and Trustworthy Systems", "International Conference on Blockchain, Metaverse and Trustworthy Systems"] },
    { core: "CAINE", names: ["International Conference on Computer Applications in Industry and Engineering"] },
    { core: "CASC", former: ["International Workshop on Computer Algebra in Scientific Computing"] },
    { core: "CICLING", names: ["International Conference on Computational Linguistics and Intelligent Text Processing"] },
    { core: "CiE", names: ["Conference on Computability in Europe"] },
    { core: "CPAIOR", names: ["International Conference on Integration of Constraint Programming, Artificial Intelligence, and Operations Research", "International Conference on Integration of AI and OR Techniques in Constraint Programming"] },
    { core: "CRITIS", names: ["International Workshop on Critical Information Infrastructure Security", "International Conference on Critical Information Infrastructures Security"] },
    { core: "DATA", names: ["International Conference on Data Management Technologies and Applications"] },
    { core: "DaWaK", names: ["International Conference on Big Data Analytics and Knowledge Discovery"] },
    { core: "DBSEC", names: ["IFIP Annual Conference on Data and Applications Security and Privacy", "Working Conference on Data and Applications Security"] },
    { ccf: "ECIR", core: "ECIR", names: ["European Conference on IR Research"] },
    { core: "ECSQARU", names: ["European Conference on Symbolic and Quantitative Approaches with Uncertainty"] },
    { core: "EDOC", names: ["International Conference on Enterprise Design, Operations, and Computing"] },
    { core: "ETHICOMP", names: ["International Conference on the Ethical and Social Impacts of ICT"] },
    { core: "EvoMUSART", reach: "music", names: ["International Conference on Computational Intelligence in Music, Sound, Art and Design", "International Conference on Evolutionary and Biologically Inspired Music, Sound, Art and Design"] },
    { core: "FASE", names: ["International Conference on Foundations and Formal Methods for Software and Systems"] },          // (its name since 2026)
    { ccf: "FC", core: "FC", names: ["International Conference on Financial Cryptography"] },
    { ccf: "FORTE", core: "FORTE", names: ["International Conference on Formal Techniques for Networked and Distributed Systems", "Formal Techniques for Distributed Systems"] },
    { core: "GD", names: ["International Symposium on Graph Drawing and Network Visualization"] },
    { core: "ICEC", coreName: "International Conference on Entertainment Computing", names: ["Joint International Conference on Entertainment Computing and Serious Games"] },
    { core: "ICGT", names: ["International Conference on Graph Transformation"] },
    { ccf: "ICSR", core: "ICSR", names: ["International Conference on Software and Software Reuse", "International Conference on Software and Systems Reuse"] },
    { core: "IEA/AIE", names: ["International Conference on Industrial, Engineering and Other Applications of Applied Intelligent Systems"] },
    { core: "IIWAS", names: ["International Conference on Information Integration and Web Intelligence"] },
    { core: "IJCRS (was RSCTC)", abbrs: ["IJCRS"] },
    { ccf: "IJTCS-FAW", names: ["International Conference on Frontiers in Algorithmics"], former: ["International Workshop on Frontiers in Algorithmics"] },
    { core: "iLRN", names: ["International Conference on Immersive Learning"] },
    { core: "IPMU", names: ["International Conference on Information Processing and Management of Uncertainty in Knowledge-Based Systems"] },
    { ccf: "ISC", core: "ISC", coreName: "Information Security Conference", exact: ["International Conference on Information Security"] },
    { core: "ISMIS", names: ["International Symposium on Methodologies for Intelligent Systems"] },
    { core: "IWCIA", names: ["International Workshop on Combinatorial Image Analysis"] },
    { core: "IWDW", names: ["International Workshop on Digital Forensics and Watermarking"] },
    { core: "IWOCA", names: ["International Workshop on Combinatorial Algorithms"] },
    { core: "JELIA", former: ["European Workshop on Logics in Artificial Intelligence"] },
    { core: "LPNMR", names: ["International Conference on Logic Programming and Nonmonotonic Reasoning"] },
    { core: "MEDES", exact: ["International Conference on Management of Digital"] },          // (so it is printed: "… EcoSystems" is cut off)
    { core: "MIG", names: ["International Conference on Motion in Games"], former: ["International Workshop on Motion in Games"] },
    { core: "MODELSWARD", names: ["International Conference on Model-Based Software and Systems Engineering"] },
    { core: "MOMM", names: ["International Conference on Advances in Mobile Computing and Multimedia Intelligence"] },
    { core: "NeSy", names: ["International Conference on Neural-Symbolic Learning and Reasoning"] },
    { core: "NLDB", names: ["International Conference on Applications of Natural Language to Information Systems"] },
    { ccf: "NLPCC", names: ["National CCF Conference on Natural Language Processing and Chinese Computing"] },
    { core: "Petri Nets", names: ["International Conference on Applications and Theory of Petri Nets and Concurrency"] },
    { core: "PKAW", names: ["Principle and Practice of Data and Knowledge Acquisition Workshop"] },
    { ccf: "PKC", core: "PKC", names: ["International Conference on Practice and Theory in Public Key Cryptography"] },
    { core: "ProvSec", names: ["International Conference on Provable and Practical Security"] },
    { core: "Qshine", names: ["International Conference on Quality, Reliability, Security and Robustness in Heterogeneous Systems", "International Conference on Quality, Reliability, Security and Robustness in Heterogeneous Networks"] },
    { core: "RAMiCS", names: ["International Conference on Relational and Algebraic Methods in Computer Science"] },
    { core: "RC", former: ["International Workshop on Reversible Computation"] },
    { ccf: "REFSQ", core: "REFSQ", names: ["International Working Conference on Requirements Engineering: Foundation for Software Quality"] },
    { core: "RoboCup", names: ["Robot World Cup"] },
    { core: "SASHIMI", former: ["International Workshop on Simulation and Synthesis in Medical Imaging"] },
    { core: "SECRYPT", exact: ["International Conference on Security and Cryptography"] },
    { ccf: "SecureComm", core: "SecureComm", names: ["International Conference on Security and Privacy in Communication Systems"] },
    { ccf: "SETTA", names: ["International Symposium on Dependable Software Engineering: Theories, Tools, and Applications"] },
    { core: "SOFSEM", names: ["International Conference on Current Trends in Theory and Practice of Informatics"] },
    { core: "SSPR", former: ["Joint IAPR International Workshops on Statistical Techniques in Pattern Recognition and Structural and Syntactic Pattern Recognition", "Joint IAPR International Workshop on Structural, Syntactic, and Statistical Pattern Recognition"] },
    { core: "SSS", names: ["International Symposium on Stabilizing, Safety, and Security of Distributed Systems", "International Symposium on Self-Stabilizing Systems"] },
    { core: "TABLEAUX", names: ["International Conference on Automated Reasoning with Analytic Tableaux and Related Methods"] },
    { core: "TrustBus", names: ["International Conference on Trust and Privacy in Digital Business"] },
    { core: "WALCOM", names: ["International Conference and Workshops on Algorithms and Computation"], former: ["International Workshop on Algorithms and Computation"] },
    { ccf: "WASA", names: ["International Conference on Wireless Algorithms, Systems, and Applications"] },
    { ccf: "WebDB", former: ["International Workshop on the World Wide Web and Databases"] },
    { core: "WISTP", names: ["IFIP International Conference on Information Security Theory and Practice"] },
    { core: "XP", names: ["International Conference on Agile Processes in Software Engineering and Extreme Programming"] },
    // (2026-12-23: the ACM's own titles, first years, mottoes and misprints included, as Scholar prints them for the papers: the volumes of the address table whose title was no name of the venue.
    // `exact`: none of them says anything where a line is cut)
    { ccf: "ASPLOS", core: "ASPLOS", exact: ["International conference on Architectual support for programming languages and operating systems"] },
    { ccf: "ASP-DAC", core: "ASPDAC", exact: ["Conference on Asia Pacific design automation"] },
    { ccf: "CHI", core: "CHI", exact: ["SIGCHI conference on Human factors in computing systems Wings for the mind", "SIGCHI conference on Human factors in computing systems Empowering people",
      "SIGCHI conference on Human factors in computing systems Reaching through technology", "SIGCHI conference on Human factors in computing systems common ground", "SIGCHI conference on Human factors in computing systems the CHI is the limit"] },
    { ccf: "CoNEXT", core: "CoNEXT", names: ["ACM Conference on Emerging Network Experiment and Technology"] },
    { ccf: "DAC", core: "DAC", exact: ["Design automation conference on Design automation"] },
    { ccf: "DIS", core: "DIS", names: ["Conference on Designing Interactive Systems: Processes, Practices, Methods, and Techniques"] },
    { ccf: "EDBT", core: "EDBT", exact: ["International conference on Extending database technology Advances in database technology"] },
    { ccf: "ICMI", core: "ICMI", exact: ["International Cconference on Multimodal Interaction", "International Conference on Multimodel Interaction"] },
    { ccf: "ICMR", core: "ICMR", exact: ["ACM International Conference on Multimedia Information Retrieval", "International Conference on Multimedia Information Retrieval"] },
    { core: "ICEC", coreName: "International Conference on Electronic Commerce", exact: ["International conference on Electronic commerce e-Commerce in Smart connected World"] },
    { core: "ISSAC", exact: ["ACM symposium on Symbolic and algebraic manipulation", "ACM-SIGSAM international symposium on Symbolic and algebraic computation", "Papers from the international symposium on Symbolic and algebraic computation"] },
    { core: "ITiCSE", names: ["Conference on Integrating Technology into Computer Science Education"], exact: ["SIGCSE/SIGCUE ITiCSEconference on Innovation and technology in computer science education"] },
    { ccf: "OOPSLA", core: "OOPSLA", exact: ["Annual conference on Object-oriented programming systems, language, and applications", "Annual ACM SIGPLAN conference on Object-oriented programing, systems, languages, and applications"] },
    { core: "PPDP", exact: ["ACM SIGPLAN international conference on Principles and practice of declaritive programming"] },
    { ccf: "Performance", exact: ["International symposium on Computer performance modelling, measurement and evaluation"] },
    { core: "SIGCSE", names: ["SIGCSE Technical Symposium on Education in Computer Science"] },
    { ccf: "SIGCOMM", core: "SIGCOMM", exact: ["Symposium on Data communications", "Data communications symposium"] },
    { ccf: "SIGIR", core: "SIGIR", exact: ["International ACM SIGIR conference on Information storage and retrieval", "Annual international ACM SIGIR conference on Information storage and retrieval",
      "Annual international ACM SIGIR conference on Research and development in informaion retrieval", "Annual international ACM SIGIR conference on Information storage and retrieval information implications into the eighties",
      "Annual international ACM SIGIR conference on Information storage and retrieval theoretical issues in information retrieval"] },
    { ccf: "SIGMETRICS", core: "SIGMETRICS", exact: ["ACM SIGMETRICS joint international conference on Computer performance modelling, measurement and evaluation", "ACM SIGMETRICS conference on Simulation, measurement and modeling of computer systems",
      "ACM SIGMETRICS conference on Computer performance modeling measurement and evaluation"] },
    { ccf: "SoCG", core: "SoCG", exact: ["Annual symposium on Symposuim on computational geometry"] },
    { ccf: "SODA", core: "SODA", exact: ["Annual ACM-SIAM symposium on Discrete algorithm"] },
    { ccf: "SOSP", core: "SOSP", exact: ["ACM symposium on Operating System Principles", "Symposium on Operating system principles"] },
    { ccf: "STOC", core: "STOC", exact: ["thiry-fourth annual ACM symposium on Theory of computing"] },
    { ccf: "WSDM", core: "WSDM", names: ["International Conference on Web Search and Web Data Mining"] },
    { ccf: "WWW", core: "WWW", exact: ["World Wide Web Conference on World Wide Web"] },
    // (the years in which a listed conference was a workshop, from the subtitles of Springer's volumes)
    { core: "ALENEX", former: ["International Workshop on Algorithm Engineering and Experimentation", "Workshop on Algorithm Engineering and Experimentation"] },
    { core: "CCA", former: ["International Workshop on Computability and Complexity in Analysis"] },
    { core: "EuroGP", former: ["European Workshop on Genetic Programming"] },
    { core: "FOGA", former: ["International Workshop on Foundations of Genetic Algorithms", "Workshop on Foundations of Genetic Algorithms"] },
    { core: "IVA", former: ["International Workshop on Intelligent Virtual Agents"] },
    { core: "JELIA", former: ["European Workshop on Logics in AI"] },
    { core: "PADL", former: ["International Workshop on Practical Aspects of Declarative Languages"] },
    { ccf: "PKC", core: "PKC", names: ["International Conference on Practice and Theory of Public-Key Cryptography", "IACR International Conference on Practice and Theory of Public-Key Cryptography"], former: ["International Workshop on Practice and Theory in Public Key Cryptosystems"] },
    { core: "TABLEAUX", former: ["International Workshop on Theorem Proving with Analytic Tableaux and Related Methods"] },

    // (2026-12-23: the IEEE's own titles, read off a list of its unranked volumes that are near a listed name; ASE's volumes are counted from the first Knowledge-Based Software Assistant conference)
    { ccf: "S&P", core: "SP", names: ["IEEE Computer Society Symposium on Research in Security and Privacy"] },
    { ccf: "ASE", core: "ASE", names: ["Knowledge-Based Software Engineering Conference"] },
    { ccf: "SECON", core: "SECON", names: ["IEEE Communications Society Conference on Sensor and Ad Hoc Communications and Networks", "IEEE Communications Society on Sensor and Ad Hoc Communications and Networks"] },
    { ccf: "MSST", names: ["IEEE Symposium on Mass Storage Systems", "IEEE Conference on Mass Storage Systems and Technologies"] },
    { ccf: "ACSAC", core: "ACSAC", names: ["Aerospace Computer Security Applications Conference"] },
    { ccf: "LCN", core: "LCN", names: ["IEEE Local Computer Network Conference"] },
    { ccf: "WISA", names: ["Web Information System and Application Conference"] },
    { ccf: "JCC", names: ["IEEE International Conference on Joint Cloud Computing"] },
    { ccf: "MASCOTS", core: "MASCOTS", names: ["IEEE International Symposium on Modeling, Analysis, and Simulation"] },
    { core: "HSI", names: ["International Conference on Human System Interactions"] },
    { core: "AICCSA", exact: ["IEEE International Conference on Computer Systems and Applications"] },
    { core: "AVSS", names: ["IEEE International Conference on Video and Signal Based Surveillance"] },
    { core: "DeSE", names: ["Developments in E-systems Engineering"] },
    { core: "VTC", names: ["IEEE Vehicular Technology Conference Fall", "IEEE Vehicular Technology Conference Spring"] },
    { core: "DSD", names: ["Euromicro Symposium on Digital Systems Design"] },
    { core: "FDL", names: ["Forum on Specification, Verification and Design Languages"] },
    { core: "ICCSA", names: ["International Conference on Computational Sciences and Its Applications"] },
    { core: "Mobiquitous", names: ["International Conference on Mobile and Ubiquitous Systems: Networking and Services"] },
    { core: "LANMAN", names: ["IEEE International Symposium on Local and Metropolitan Area Networks"], former: ["IEEE Workshop on Local and Metropolitan Area Networks"] },
    { ccf: "IJCNN", core: "IJCNN", names: ["IEEE-INNS-ENNS International Joint Conference on Neural Networks"] },
    { ccf: "IROS", core: "IROS", names: ["IEEE/RSJ International Conference on Intelligent Robot and Systems"] },
    { core: "KES", names: ["International Conference on Knowledge-Based Intelligent Electronic Systems"] },
    { core: "CLEI", names: ["Conferencia Latinoamericana en Informática"] },

    // (2026-12-23: the ACM's own titles of listed conferences' volumes that no name above fits, read off a list of its unranked volumes that are near a listed name)
    { core: "MIG", names: ["ACM SIGGRAPH Conference on Motion in Games", "International Conference on Motion, Interaction, and Games", "Motion, Interaction and Games"] },
    { core: "CHIIR", names: ["Conference on Human Information Interaction and Retrieval"] },
    { core: "MMSys", names: ["ACM SIGMM Conference on Multimedia Systems"] },
    { ccf: "ANCS", names: ["ACM/IEEE Symposium on Architecture for Networking and Communications Systems"] },
    { ccf: "ICSSP", core: "ICSSP", names: ["International Conference on Software and Systems Process", "International Conference on Software and Systems Processes"] },
    { core: "PPDP", names: ["ACM SIGPLAN Symposium on Principles and Practices of Declarative Programming"] },
    { ccf: "PPoPP", core: "PPoPP", names: ["ACM SIGPLAN Symposium on Principles and Practices of Parallel Programming"] },
    { core: "IDEAS", names: ["International Database Applications and Engineering Symposium", "International Database Engineered Applications Symposium"] },
    { ccf: "IWQoS", core: "IWQoS", names: ["International Symposium on Quality of Service"] },
    { ccf: "MEMOCODE", core: "MEMOCODE", names: ["International Symposium on Formal Methods and Models for System Design"] },
    { ccf: "LCTES", core: "LCTES", names: ["ACM SIGPLAN/SIGBED Conference on Languages, Compilers, Tools and Theory for Embedded Systems"] },
    { core: "HASKELL", names: ["ACM Symposium on Haskell"] },
    { core: "OPENSYM", names: ["International Symposium on Wikis and Open Collaboration"] },
    { ccf: "SIGMETRICS", core: "SIGMETRICS", names: ["ACM SIGMETRICS International Conference on Measurement and Modeling of Computer Science"] },
    { ccf: "SIGCOMM", core: "SIGCOMM", names: ["ACM Symposium on Communications Architectures and Protocols", "ACM SIGCOMM Conference on Communications Architectures and Protocols", "Symposium Proceedings on Communications Architectures and Protocols",
      "Conference Proceedings on Communications Architectures, Protocols and Applications"] },

    // ---- journals (kind J)
    { ccf: "TOPS", kind: "J", names: ["ACM Transactions on Information and System Security"] },
    // the speech journal of the IEEE Signal Processing Society, under its earlier name (1993–2005)
    { ccf: "TASLP", kind: "J", names: ["IEEE Transactions on Speech and Audio Processing", "IEEE Trans. Speech Audio Process."] },
    // IEEE Transactions on Neural Networks until 2011 (Neural Networks and Learning Systems since)
    { ccf: "TNNLS", kind: "J", names: ["IEEE Transactions on Neural Networks", "IEEE Trans. Neural Networks"] },
    // names the journals had (Bioinformatics was printed with its publisher's city until 2005; Computer Networks, ISDN until 1998; Graphical Models, with Image Processing until 1998; the IEEE's robotics
    // journal was Robotics and Automation until 2003; Frontiers of Computer Science was "in China" until 2010)
    { ccf: "Bioinformatics", kind: "J", names: ["Bioinformatics-Oxford"] },
    { ccf: "CN", kind: "J", names: ["Computer Networks and ISDN Systems"] },
    { ccf: "GMOD", kind: "J", names: ["Graphical Models and Image Processing", "CVGIP: Graphical Models and Image Processing"] },
    { ccf: "TR", kind: "J", names: ["IEEE Transactions on Robotics and Automation", "IEEE Trans. Robotics and Automation"] },
    { ccf: "FCS", kind: "J", names: ["Frontiers of Computer Science in China"] },
    { ccf: "INFORMS", kind: "J", names: ["ORSA Journal on Computing"] },          // (until 1995)
    { ccf: "JETTA", kind: "J", names: ["Journal of Electronic Testing"] },          // (what its publisher prints)
    { ccf: "SPE", kind: "J", names: ["SP & E"] },          // (spaced, it began like the acronym of S&P)
    // the parts of the IEEE's Systems, Man and Cybernetics journal (until 2012): Part A is today's Systems, Part B today's Cybernetics (Part B (Cybernetics), with the subtitle in a parenthesis, says too little)
    { ccf: "TSMC", kind: "J", names: ["IEEE Transactions on Systems, Man, and Cybernetics, Part A: Systems and Humans"] },
    { ccf: "IEEE Transactions on Cybernetics", kind: "J", names: ["IEEE Transactions on Systems, Man, and Cybernetics, Part B: Cybernetics"] },
    { ccf: "TCASI", kind: "J", names: ["IEEE Transactions on Circuits and Systems I: Fundamental Theory and Applications"] },          // (until 2003; "Regular Papers" since)
    // the title without the subtitle the list adds: what Elsevier's journals are printed as ("Computational Geometry 1 (1)" — 23 strings of the real profiles)
    { ccf: "JSA", kind: "J", names: ["Journal of Systems Architecture"] },
    { ccf: "CGTA", kind: "J", volume: ["Computational Geometry"] },
    { ccf: "NLE", kind: "J", volume: ["Natural Language Processing"] },          // (Cambridge's new name for it, since 2025)
    { ccf: "Performance Evaluation: An International Journal", kind: "J", volume: ["Performance Evaluation"] },
    // ISO-4 abbreviations as DBLP / BibTeX print them (the full names already match by themselves)
    { ccf: "TOG", kind: "J", names: ["ACM Trans. Graph.", "ACM Trans. on Graphics"] },
    { ccf: "TOCS", kind: "J", names: ["ACM Trans. Comput. Syst."] },
    { ccf: "TODS", kind: "J", names: ["ACM Trans. Database Syst."] },
    { ccf: "TOIS", kind: "J", names: ["ACM Trans. Inf. Syst."] },
    { ccf: "TOPLAS", kind: "J", names: ["ACM Trans. Program. Lang. Syst."] },
    { ccf: "TOSEM", kind: "J", names: ["ACM Trans. Softw. Eng. Methodol."] },
    { ccf: "TOCHI", kind: "J", names: ["ACM Trans. Comput. Hum. Interact."] },
    { ccf: "TSE", kind: "J", names: ["IEEE Trans. Softw. Eng."] },
    { ccf: "TPAMI", kind: "J", names: ["IEEE Trans. Pattern Anal. Mach. Intell."] },
    { ccf: "TIP", kind: "J", names: ["IEEE Trans. Image Process."] },
    { ccf: "TVCG", kind: "J", names: ["IEEE Trans. Vis. Comput. Graph."] },
    { ccf: "TIT", kind: "J", names: ["IEEE Trans. Inf. Theory"] },
    { ccf: "TC", kind: "J", names: ["IEEE Trans. Comput."] },
    { ccf: "TKDE", kind: "J", names: ["IEEE Trans. Knowl. Data Eng."] },
    { ccf: "TPDS", kind: "J", names: ["IEEE Trans. Parallel Distributed Syst.", "IEEE Trans. Parallel Distrib. Syst."] },
    { ccf: "TMC", kind: "J", names: ["IEEE Trans. Mob. Comput."] },
    { ccf: "TDSC", kind: "J", names: ["IEEE Trans. Dependable Secur. Comput.", "IEEE Trans. Dependable Secure Comput."] },
    { ccf: "TIFS", kind: "J", names: ["IEEE Trans. Inf. Forensics Secur."] },
    { ccf: "TON", kind: "J", names: ["IEEE/ACM Trans. Netw.", "IEEE/ACM Transactions on Networking"] },
    { ccf: "IJCV", kind: "J", names: ["Int. J. Comput. Vis.", "Int. J. Comput. Vision"] },
    { ccf: "JMLR", kind: "J", names: ["J. Mach. Learn. Res."] },
    { ccf: "VLDBJ", kind: "J", names: ["VLDB J."] },
    // (2026-12-22, from the titles of Springer's volumes: the names these had or have, which share no word with the listed one)
    { ccf: "FSCD", core: "FSCD", names: ["Rewriting Techniques and Applications", "Term Rewriting and Applications"] },
    { ccf: "MSN", names: ["Mobile Ad-hoc and Sensor Networks"] },
    { core: "ETHICOMP", names: ["Ethical and Social Impacts of Information and Communication Technology"] },
    { core: "WAW", names: ["Modelling and Mining Networks"] },
    // unranked events that a ranked venue's name would otherwise claim (found by running the names of the most-cited conferences through the matcher);
    { ccf: "SCIS", kind: "J", volumeYear: [2023, 66] },
    { ccf: "JCST", kind: "J", volumeYear: [2019, 34] },
    // (the services federation's conferences, at Springer since 2018; "International Conference on Cloud Computing" was before that, and is, the name of the EAI's CloudComp and once of CloudCom)
    { shadow: [{ name: "International Conference on Web Services", since: 2018 }, { name: "International Conference on Big Data", since: 2018 }, { name: "World Congress on Services", since: 2018 }, { name: "International Conference on Cloud Computing" }] },
    // (2026-12-23: from the names of the 2,264 conferences of Springer's volumes: scripts/links/names.mjs)
    { shadow: [{ name: "Computer Vision Conference" }, { name: "Intelligent Systems Conference" }, { name: "International Conference on Intelligent Systems", not: "(is" }, { name: "International Conference on Security and Privacy" }, { name: "International Conference on Algorithms and Computation" }, { name: "International Conference on Parallel and Distributed Computing", whole: true }, { name: "International Conference on Information Security and Cryptology", not: "inscrypt" },
      { acronym: "ICCCN", with: "computing and communication networks" }, { acronym: "CIS", with: "congress on intelligent systems" }, { acronym: "ICBC", with: "conference on blockchain (icbc" }, { acronym: "CIT", with: "intelligent information technology" },
      { acronym: "ISDA", with: "digital applications" }, { acronym: "ICMLA", with: "machine learning algorithms" }] },
    { ccf: "FG", core: "FG", also: ["FGR", "AFGR"] },
    { ccf: "HotNets", also: ["HotNet"] },
    { core: "DSD", names: ["Euromicro Conference on Digital System Design, Architectures, Methods and Tools"] },
    { core: "ESANN", names: ["European Symposium on Artificial Neural Networks, Computational Intelligence and Machine Learning"] },
    { core: "IECON", exact: ["International Conference on Industrial Electronics, Control, Instrumentation, and Automation"] },
    { core: "PIMRC", exact: ["IEEE International Symposium on Personal, Indoor and Mobile Radio Communications, Wireless Networks - Catching the Mobile Future"] },
    { core: "IEEE SIS", exact: ["IEEE Swarm Intelligence Symposium SIS"], also: ["SIS"] },          // (alone, SIS is several other events)
    { core: "SEAA", also: ["EUROMICRO"] },          // (its sponsor's and its own first name)
    { core: "EANN", also: ["INNS"] },          // (the International Neural Network Society, which sponsors it)
    { core: "ISARC", also: ["IAARC"] },          // (the association that holds it)
    { shadow: [{ acronym: "ICCI", with: "computing and informatics" }, { name: "AI" }, { name: "IoT" }, { acronym: "FPGA", with: "fpga world" }, // (2026-12-22: events that share an acronym and a word of the subject with a listed venue, from the titles of Springer's volumes)
      { acronym: "DIS", with: "dynamics of information" }, { acronym: "ACC", with: "computing and communications" }, { acronym: "CISIS", with: "security for information systems" }, { acronym: "CISIS", with: "soco" }, { acronym: "ICIP", with: "on information processing" },
      { acronym: "HSI", with: "social issues" }, { acronym: "ACSAC", with: "architecture" }, { acronym: "PST", with: "kdd" }, { acronym: "PACT", with: "parallel computing technologies" }, { acronym: "BigData", with: "ccf conference" }, { acronym: "WISE", with: "information security education" }, { acronym: "WISE", with: "ifip" },
      { acronym: "ICIS", with: "intelligence science" }, { acronym: "BigData", with: "held as part of the services" }, { acronym: "ITC", with: "teletraffic" }, { acronym: "ALIFE", with: "cooperative intelligent" }, { acronym: "IDEAS", with: "geoinformatics" }, { acronym: "IPEC", with: "conference proceedings ipec" }, { name: "Multi-Agent Systems" }, { name: "Multiagent Systems" }, { name: "Digital Games Research Association" }, { acronym: "CIDM", with: "international conference on cidm" }, { acronym: "ISI", with: "intelligent informatics" }, { acronym: "ICALP", with: "arabic" }, { acronym: "ICIS", with: "communications security" }, { acronym: "ICCI", with: "computing and information" }, { acronym: "CISIS", with: "iceute" }, { acronym: "CVC", with: "computer vision conference" }, { acronym: "ISPA", with: "image and signal" }, { acronym: "ICCS", with: "on computer systems" }, { name: "Symposium on Computer Systems" },
      { name: "Computer Animation" }, { name: "Conference on Computer Animation" }, { text: "dagstuhl seminar" }, { text: "new trends in databases and information systems" }, { text: "bioinformatics research and applications", not: "symposium" }, { text: "artificial intelligence and education" }, { text: "artificial intelligence for education" }, { acronym: "SSS", with: "systems security" }, { acronym: "IES", with: "embedded systems" }, { acronym: "SDM", with: "secure data management" }, { acronym: "ICECCS", with: "communication systems" }, { acronym: "ARES", with: "cross domain" }, "ICISC", "NCVPRIPG", { name: "Privacy, Security, and Trust in KDD" }, { name: "Computer Vision, Pattern Recognition, Image Processing, and Graphics" },
      { acronym: "WISA", with: "security" }, { acronym: "ISC", with: "supercomputing" }, { acronym: "ISC", with: "cryptology" }, { acronym: "ICCC", with: "communications" }, { acronym: "ICCC", with: "cybernetics" }, { acronym: "SPIN", with: "physics" }, { name: "ACM Symposium on Applied Computing" }, { name: "Symposium on Applied Computing" }, { acronym: "ICCC", with: "cognitive" }, { acronym: "ICWS", with: "held as part of the services" }, { acronym: "CLOUD", with: "held as part of the services" }, { acronym: "CLOUD", with: "smart computing frontier" }, { acronym: "ICBC", with: "smart computing frontier" }, { acronym: "ICWS", with: "smart computing frontier" }, { acronym: "SERVICES", with: "held as part of the services" }, { acronym: "SERVICES", with: "smart computing frontier" }, { acronym: "ICST", with: "on science" }, { acronym: "ACE", with: "ace '90" }, { acronym: "NPC", with: "personal communications" }, { acronym: "ICDS", with: "power system" }, { acronym: "ICICS", with: "communications and signal processing" }, { acronym: "ISCC", with: "creative computing" }, { acronym: "ICBC", with: "held as part of the services" }, { name: "Annual Technical Conference" }, { name: "Virtual Reality International Conference" }, { name: "International Conference on Virtual Reality" }, { name: "International Symposium on Computer Vision" }, { name: "International Symposium on Computers in Education" }, { name: "IEEE Region 10 Symposium" }, { name: "Annual Information Security Symposium" }, { name: "International Conference on Communications" }, { name: "International Conference on Networking" }, { acronym: "BigData", with: "congress" }, { acronym: "ICDM", with: "industrial" }, { acronym: "IAS", with: "industry" }, { acronym: "ICC", with: "cartographic" }, { acronym: "EURO", with: "asic" }, { acronym: "CIS", with: "cybernetic intelligent" }, { acronym: "ICIS", with: "systems" }, { acronym: "ICCE", with: "consumer" }, { acronym: "ICCE", with: "berlin" }, { name: "Proceedings of the ACM on Computer Graphics and Interactive Techniques" }, "SIGIR-AP", "ICAI", "ICAIE", "SIIE", "ISCTURKEY", "ISCTurkiye", "ICONIC", "ICSyS", { acronym: "ICCS", with: "circuits" }, { acronym: "ICCAS", with: "circuits" }, "ANNSIM", { acronym: "MAS", with: "simulation" }, "CISP", "TENSYMP", "ASYU", "CAI", "ICTIR", "ISCISC", "ICCIT", "COMM", "ICNLP", "MODSIM", "ONCON", "IntelliSys", "ICALTE", "ICSOFT-PT", { acronym: "ICICS", with: "communication systems" }, "ICOIN", { acronym: "SOCC", with: "soc conference" }, { acronym: "SOCC", with: "system-on-chip" }] },
    // (2026-12-24: the IEEE's regional SoutheastCon, whose proceedings bear the tag SECON-02; the symposia on Volume Visualization, beside IEEE VIS, whose first word reads as a volume's; the
    // Information Visualization symposium with the tag INFVIS-98, which is not CORE's InfVis)
    { shadow: [{ text: "southeastcon" }, { text: "volume visualization" }, { acronym: "InfVis", with: "on information visualization" }] }
  ];
});
