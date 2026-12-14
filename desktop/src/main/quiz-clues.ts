/** Hand-written clues, from the hardest to the easiest. A third one, with the letters, is added by the quiz. */
export interface SeriesClues {
  /** Every title the player may answer. The first words are enough: "Naruto" also covers "Naruto Shippuden". */
  titles: string[];
  clues: [string, string];
  characters: Record<string, [string, string]>;
}

export const SERIES_CLUES: SeriesClues[] = [
  {
    titles: ["Seven Deadly Sins", "Nanatsu no Taizai", "7DS"],
    clues: ["Une princesse part chercher une bande de chevaliers accusés de trahison.", "Le héros tient une taverne posée sur le dos d'un cochon géant."],
    characters: {
      Ban: ["Il vole tout ce qui lui plaît, surtout à boire.", "Immortel, il représente l'Avarice et porte la marque du renard."],
      Meliodas: ["Il a l'air d'un enfant, mais il a plus de 3 000 ans.", "Capitaine au tatouage de dragon, il représente la Colère."],
      King: ["Son arme est une lance qui change de forme.", "Chef des fées, il représente la Paresse et dort sur son oreiller volant."],
      Diane: ["Elle se bat avec un marteau de guerre nommé Gideon.", "Géante, elle représente l'Envie et porte la marque du serpent."],
      Escanor: ["Il est timide la nuit et méprisant le jour.", "Plus le soleil monte, plus il est fort. Il représente l'Orgueil."],
      Merlin: ["Elle a arrêté son propre temps pour ne pas vieillir.", "Plus grande magicienne de Britannia, elle représente la Gourmandise."],
      Gowther: ["Les émotions des autres lui sont étrangères.", "C'est une poupée, marquée de la chèvre, qui représente la Luxure."],
      "Elizabeth Liones": ["Elle cache un de ses yeux sous ses cheveux d'argent.", "C'est la troisième princesse du royaume, et elle sait guérir."]
    }
  },
  {
    titles: ["Naruto", "Boruto"],
    clues: ["Des équipes de trois élèves et un maître partent en mission.", "Neuf créatures à queues sont enfermées dans des êtres humains."],
    characters: {
      "Naruto Uzumaki": ["Il a grandi seul et adore les ramens.", "Un renard à neuf queues est enfermé en lui, et il veut devenir Hokage."],
      "Sasuke Uchiha": ["Il quitte son village pour devenir plus fort.", "Dernier survivant de son clan, il veut se venger de son frère."],
      "Itachi Uchiha": ["Des corbeaux accompagnent ses illusions.", "Membre de l'Akatsuki, il a éliminé son clan en n'épargnant que son petit frère."],
      "Madara Uchiha": ["Il a fondé son village avec son plus grand rival.", "Il veut plonger le monde entier dans un rêve grâce à la lune."],
      "Kakashi Hatake": ["Il arrive toujours en retard et lit un roman coquin.", "Son visage est masqué et son bandeau cache un œil copieur."],
      "Sakura Haruno": ["Elle a appris la médecine auprès de la cinquième Hokage.", "Cheveux roses et poing capable de fendre le sol."],
      "Hinata Hyuga": ["Timide, elle admire le héros depuis l'enfance.", "Ses yeux blancs voient la circulation de l'énergie."],
      "Minato Namikaze": ["On le surnomme l'Éclair jaune.", "Quatrième Hokage, il s'est sacrifié le jour de la naissance de son fils."],
      Jiraiya: ["Il écrit des romans pour adultes.", "Ermite aux crapauds, il a été le maître du héros."],
      Gaara: ["Il ne dort presque jamais.", "Il commande le sable et porte le mot amour sur le front."],
      Pain: ["Six corps, une seule volonté.", "Chef de l'Akatsuki, il veut que le monde connaisse la souffrance."],
      "Obito Uchiha": ["Enfant, il portait des lunettes de ninja et arrivait en retard.", "Il se cache derrière un masque orange à un seul trou."]
    }
  },
  {
    titles: ["One Piece"],
    clues: ["Manger un certain fruit donne un pouvoir, mais empêche de nager.", "Un équipage au chapeau de paille cherche le trésor du Roi des pirates."],
    characters: {
      "Monkey D Luffy": ["Il pense surtout à la viande.", "Son corps est en caoutchouc et il porte un chapeau de paille."],
      "Roronoa Zoro": ["Il se perd même en ligne droite.", "Il manie trois sabres, dont un entre les dents."],
      Nami: ["Elle adore l'argent et les mandarines.", "C'est la navigatrice, et elle commande la météo avec son bâton."],
      Sanji: ["Il ne se bat jamais avec les mains.", "Cuisinier au sourcil en spirale, il ne lève pas la main sur une femme."],
      "Nico Robin": ["Elle est la seule à lire une écriture interdite.", "Archéologue, elle fait pousser des bras où elle veut."],
      "Trafalgar Law": ["Son équipage voyage en sous-marin.", "Chirurgien de la mort, il échange et découpe tout dans son espace."],
      "Portgas D Ace": ["Il s'endort en plein repas.", "Commandant dans la flotte de Barbe Blanche, il a le pouvoir du feu."],
      Shanks: ["Il a perdu un bras pour sauver un enfant.", "Empereur aux cheveux roux, il a donné son chapeau au héros."],
      "Boa Hancock": ["Elle est persuadée que sa beauté lui fait tout pardonner.", "Impératrice pirate, elle change en pierre ceux qui la désirent."],
      Kaido: ["Il a tenté maintes fois de mourir, sans succès.", "Empereur aux cent bêtes, il se change en dragon."],
      Yamato: ["Ce personnage a longtemps porté des menottes explosives.", "Enfant de Kaido, il dit être Kozuki Oden."],
      "Tony Tony Chopper": ["Quand on le complimente, il insulte et il danse.", "Médecin de bord, c'est un renne au nez bleu."],
      Brook: ["Il demande à voir les culottes.", "Musicien squelette, il veut revoir une baleine."]
    }
  },
  {
    titles: ["Dragon Ball", "DBZ", "DBS"],
    clues: ["Sept objets réunis permettent de faire un vœu.", "Des guerriers de l'espace changent de couleur de cheveux en devenant plus forts."],
    characters: {
      "Son Goku": ["Il a appris à se battre sur l'île d'un vieux maître pervers.", "Saiyan élevé sur Terre, il voyage sur un nuage et crie Kamehameha."],
      Vegeta: ["Sa fierté le perd autant qu'elle le porte.", "Prince des Saiyans, il reste l'éternel rival du héros."],
      "Son Gohan": ["Sa mère voulait en faire un savant.", "Fils du héros, il bat Cell alors qu'il est encore enfant."],
      Frieza: ["Il se déplace dans un petit siège volant.", "Tyran de l'espace, il a détruit la planète des Saiyans."],
      Piccolo: ["Il ne boit que de l'eau.", "Namek vert en cape blanche, il a entraîné le fils du héros."],
      Trunks: ["Il possède une épée et une veste en jean.", "Il vient du futur pour prévenir d'une catastrophe."],
      "Goku Black": ["Il a volé le corps d'un autre.", "Cet ennemi a les cheveux roses quand il se transforme."],
      Beerus: ["Il peut détruire un monde pour un dessert raté.", "Dieu de la Destruction, il a l'allure d'un chat violet."],
      Broly: ["Son père l'a élevé loin de tout.", "Saiyan légendaire, sa force grandit tant qu'il est en colère."]
    }
  },
  {
    titles: ["Bleach"],
    clues: ["Un lycéen voit les fantômes depuis toujours.", "Des faucheurs d'âmes libèrent le pouvoir de leur sabre en l'appelant par son nom."],
    characters: {
      "Ichigo Kurosaki": ["Son prénom fait penser à une fraise.", "Lycéen aux cheveux orange, il est devenu shinigami remplaçant."],
      "Rukia Kuchiki": ["Elle dessine des lapins pour expliquer.", "Elle a donné ses pouvoirs au héros, et son sabre est de glace."],
      "Sosuke Aizen": ["Tout le monde le croyait doux et prévenant.", "Capitaine traître, son sabre trompe les cinq sens."],
      "Kenpachi Zaraki": ["Il porte un cache-œil pour se brider.", "Capitaine de la 11e division, il ne vit que pour se battre."],
      "Byakuya Kuchiki": ["Il fait toujours passer la loi avant le cœur.", "Noble capitaine, son sabre se change en pétales de cerisier."],
      "Toshiro Hitsugaya": ["On le prend pour un écolier, et il déteste ça.", "Plus jeune capitaine, il commande un dragon de glace."],
      "Ulquiorra Cifer": ["Il ne comprend pas ce qu'est un cœur.", "Quatrième Espada, des lignes vertes coulent sous ses yeux."],
      "Kisuke Urahara": ["Il tient une petite boutique de bonbons.", "Ancien capitaine, il porte un bob rayé et des sandales de bois."],
      "Orihime Inoue": ["Ses recettes font peur à ses amis.", "Ses épingles à cheveux ont le pouvoir de tout annuler."]
    }
  },
  {
    titles: ["Attack on Titan", "L'Attaque des Titans", "Shingeki no Kyojin", "SNK", "AOT"],
    clues: ["L'humanité vit derrière trois grands murs.", "Des soldats se déplacent avec des câbles et visent la nuque de géants."],
    characters: {
      "Eren Yeager": ["Il porte une clé autour du cou.", "Il a vu sa mère dévorée, et veut exterminer tous les géants."],
      "Mikasa Ackerman": ["Elle ne quitte jamais son écharpe rouge.", "Meilleure recrue de sa promotion, elle protège son frère adoptif."],
      Levi: ["Il ne supporte pas la poussière.", "Petit caporal-chef, il est le soldat le plus fort de l'humanité."],
      "Armin Arlert": ["Il rêve de voir la mer.", "Blond et stratège, il est l'ami d'enfance du héros."],
      "Hange Zoe": ["Ce personnage donne des prénoms à ses cobayes.", "Savant à lunettes, il se passionne pour les géants."],
      "Erwin Smith": ["Enfant, il a posé une question de trop à son père.", "Commandant du Bataillon d'exploration, il a perdu un bras."],
      "Reiner Braun": ["Sa tête ne sait plus qui il est vraiment.", "Grand blond solide, il cache une armure."],
      "Annie Leonhart": ["Son père lui a appris à se battre avec les jambes.", "Blonde et froide, elle finit prisonnière d'un cristal."],
      "Historia Reiss": ["Elle s'est longtemps fait appeler autrement.", "Petite blonde douce, elle devient reine."]
    }
  },
  {
    titles: ["Demon Slayer", "Kimetsu no Yaiba", "KNY"],
    clues: ["Tout se passe au Japon, au début du XXe siècle.", "Des combattants maîtrisent leur souffle pour décapiter des démons."],
    characters: {
      "Tanjiro Kamado": ["Son odorat est hors du commun.", "Vendeur de charbon, il porte des boucles d'oreilles et veut guérir sa sœur."],
      "Nezuko Kamado": ["Elle voyage le jour dans une boîte.", "Devenue démon, elle garde un bambou dans la bouche."],
      "Zenitsu Agatsuma": ["Il demande toutes les filles en mariage.", "Peureux et blond, il frappe comme la foudre quand il dort."],
      "Inosuke Hashibira": ["Il écorche le nom de tout le monde.", "Élevé par des sangliers, il en porte la tête."],
      "Kyojuro Rengoku": ["Il mange en criant que c'est délicieux.", "Pilier de la Flamme, il protège les passagers d'un train."],
      "Giyu Tomioka": ["Il ne comprend pas qu'on ne l'aime pas.", "Pilier de l'Eau, son habit est coupé en deux motifs."],
      "Shinobu Kocho": ["Elle sourit pour cacher sa colère.", "Pilier de l'Insecte, elle tue les démons par le poison."],
      "Tengen Uzui": ["Il se présente comme un dieu de la fête.", "Ancien ninja, il a trois épouses et tout doit être flamboyant."],
      "Muichiro Tokito": ["Il oublie presque tout.", "Pilier de la Brume, il a atteint ce rang en deux mois."],
      "Mitsuri Kanroji": ["Elle cherche un mari plus fort qu'elle.", "Pilier de l'Amour, ses cheveux sont roses et verts."],
      "Muzan Kibutsuji": ["Il change d'apparence et même de famille.", "Premier démon, il a créé tous les autres et craint le soleil."],
      Akaza: ["Il refuse de s'en prendre aux femmes.", "Troisième Lune supérieure, il se bat à mains nues, le corps rayé."],
      Kokushibo: ["Son frère jumeau l'a toujours dépassé.", "Première Lune supérieure, il a six yeux."]
    }
  },
  {
    titles: ["Jujutsu Kaisen", "JJK"],
    clues: ["Les émotions négatives des humains donnent naissance à des monstres.", "Un lycéen avale un doigt maudit et rejoint une école d'exorcistes à Tokyo."],
    characters: {
      "Satoru Gojo": ["Il est arrogant, et adore les sucreries.", "Professeur aux yeux bandés, il est le plus fort, et l'infini le protège."],
      "Ryomen Sukuna": ["Il n'agit que pour son propre plaisir.", "Roi des fléaux, il reste de lui vingt doigts."],
      "Yuji Itadori": ["Son grand-père lui a demandé d'aider les autres.", "Sportif aux cheveux roses, il partage son corps avec un roi maudit."],
      "Megumi Fushiguro": ["Son prénom est souvent donné aux filles.", "Ses ombres deviennent des chiens et d'autres créatures."],
      "Nobara Kugisaki": ["Elle vient de la campagne et adore le shopping.", "Elle se bat avec un marteau et des clous."],
      "Toji Fushiguro": ["Il joue aux courses, et perd.", "Sans aucune énergie occulte, il est le tueur d'exorcistes."],
      "Suguru Geto": ["Il a quitté son école après une mission qui a mal tourné.", "Ancien ami du plus fort, il avale les fléaux pour les contrôler."],
      "Kento Nanami": ["Il déteste les heures supplémentaires.", "Ancien employé de bureau, il vise toujours la proportion 7 contre 3."],
      "Yuta Okkotsu": ["Son amie d'enfance ne l'a jamais vraiment quitté.", "Élève de classe S, il est lié à l'esprit de Rika."],
      "Maki Zenin": ["Sa famille la méprise.", "Elle porte des lunettes pour voir les fléaux et manie toutes les armes."],
      Mahito: ["Il s'amuse à étudier l'âme humaine.", "Fléau au visage couturé, il déforme les corps en les touchant."]
    }
  },
  {
    titles: ["Chainsaw Man", "CSM"],
    clues: ["Plus une chose fait peur, plus le monstre qui porte son nom est fort.", "Un garçon très pauvre a fusionné avec son chien pour devenir chasseur."],
    characters: {
      Denji: ["Son rêve était de manger une tartine à la confiture.", "Il tire la corde sur sa poitrine et une lame sort de sa tête."],
      Makima: ["Elle aime le cinéma et les chiens.", "Chef de la sécurité publique aux yeux cerclés, tout le monde lui obéit."],
      Power: ["Elle ment tout le temps et ne tire pas la chasse.", "Démone du sang à cornes, elle adore son chat Nyako."],
      "Aki Hayakawa": ["Il fume et fait la cuisine pour ses colocataires.", "Chasseur au chignon, il a passé un contrat avec le démon Renard."],
      Reze: ["Elle travaille dans un café.", "Il suffit de tirer la goupille à son cou pour que tout explose."],
      Pochita: ["Il a été sauvé par un peu de sang.", "Petit chien orange, il a une lame sur le front."],
      Kobeni: ["Elle travaille pour payer les études de son frère.", "Toujours terrifiée, elle pleure mais elle survit."]
    }
  },
  {
    titles: ["Hunter x Hunter", "HxH"],
    clues: ["Un garçon passe un examen très dangereux pour retrouver son père.", "Le Nen y prend six formes, et la Brigade Fantôme y sème la mort."],
    characters: {
      "Gon Freecss": ["Il pêche depuis qu'il est tout petit.", "Garçon en vert, son attaque commence par pierre-feuille-ciseaux."],
      "Killua Zoldyck": ["Il dépense tout en chocolat.", "Né dans une famille d'assassins, il se bat avec la foudre."],
      Kurapika: ["Il étudie beaucoup et ne pardonne pas.", "Ses yeux deviennent rouges, et ses chaînes visent la Brigade."],
      Hisoka: ["Il laisse vivre les adversaires qui pourraient progresser.", "Magicien au visage peint, il se bat avec des cartes."],
      "Chrollo Lucilfer": ["Il lit dès qu'il a un moment.", "Chef de la Brigade, il vole les pouvoirs et les range dans un livre."],
      Meruem: ["Une joueuse aveugle le bat à chaque partie.", "C'est le roi des fourmis chimères."],
      "Isaac Netero": ["Il a prié dix mille fois par jour.", "Vieux président des Hunters, une statue aux cent bras frappe pour lui."],
      "Illumi Zoldyck": ["Il surveille son petit frère de très près.", "Assassin aux longs cheveux noirs, il plante des aiguilles."]
    }
  },
  {
    titles: ["My Hero Academia", "Boku no Hero Academia", "MHA", "BNHA"],
    clues: ["Huit personnes sur dix naissent avec un don.", "Un garçon sans pouvoir entre au lycée Yuei grâce à son idole."],
    characters: {
      "Izuku Midoriya": ["Il note tout dans des carnets.", "Cheveux verts, il a reçu le One For All."],
      "Katsuki Bakugo": ["Il surnomme tout le monde, jamais gentiment.", "Sa sueur explose, comme son caractère."],
      "Shoto Todoroki": ["Il adore les nouilles froides.", "Moitié glace, moitié feu, son père est un héros célèbre."],
      "All Might": ["Il ne peut plus combattre que quelques heures par jour.", "Symbole de la Paix, il sourit toujours."],
      "Ochaco Uraraka": ["Elle veut gagner de l'argent pour ses parents.", "D'un toucher, elle retire la gravité."],
      "Himiko Toga": ["Elle tombe amoureuse très facilement.", "Elle boit le sang des autres pour prendre leur apparence."],
      Dabi: ["Il a un compte à régler avec un grand héros.", "Corps brûlé et agrafé, ses flammes sont bleues."],
      "Tomura Shigaraki": ["Il se gratte le cou sans arrêt.", "Tout ce qu'il touche avec cinq doigts tombe en poussière."],
      Hawks: ["Il voudrait un monde où les héros ont du temps libre.", "Numéro deux, il contrôle chaque plume de ses ailes rouges."]
    }
  },
  {
    titles: ["Death Note"],
    clues: ["Un dieu qui s'ennuie laisse tomber un objet sur Terre.", "Écrire un nom dans un carnet suffit à tuer."],
    characters: {
      "Light Yagami": ["Élève modèle, il cache un téléviseur dans un paquet de chips.", "Il se fait appeler Kira et veut être le dieu d'un monde nouveau."],
      "L Lawliet": ["Il s'assoit toujours accroupi.", "Détective anonyme, pieds nus et cerné, il se nourrit de sucre."],
      Ryuk: ["Il regarde tout cela pour se distraire.", "Dieu de la mort, il raffole des pommes."],
      "Misa Amane": ["Mannequin célèbre, elle a donné la moitié de sa vie.", "Blonde gothique, elle est le second Kira."],
      Near: ["Il joue avec des figurines en réfléchissant.", "Tout en blanc, il reprend la chasse à Kira."]
    }
  },
  {
    titles: ["Fullmetal Alchemist", "FMA", "FMAB"],
    clues: ["Pour obtenir quelque chose, il faut donner une chose de même valeur.", "Deux frères cherchent la pierre philosophale pour retrouver leur corps."],
    characters: {
      "Edward Elric": ["Dire qu'il est petit est une très mauvaise idée.", "Alchimiste d'État, il a un bras et une jambe en métal."],
      "Alphonse Elric": ["Il recueille tous les chats qu'il croise.", "Son âme est attachée à une grande armure vide."],
      "Roy Mustang": ["Il est inutile les jours de pluie.", "Colonel ambitieux, il crée des flammes en claquant des doigts."],
      Scar: ["Son peuple a été massacré par l'armée.", "Une croix marque son visage, et son bras droit détruit tout."],
      "Riza Hawkeye": ["Elle surveille le dos de son supérieur.", "Lieutenante, elle ne rate jamais un tir."],
      "Maes Hughes": ["Il montre les photos de sa fille à tout le monde.", "Militaire à lunettes, il lance des couteaux."],
      Envy: ["Il prend l'apparence de n'importe qui.", "Homoncule aux longs cheveux verts, il jalouse les humains."]
    }
  },
  {
    titles: ["One Punch Man", "OPM"],
    clues: ["Une association classe les héros de C à S.", "Le héros s'ennuie, car il gagne toujours d'un seul coup."],
    characters: {
      Saitama: ["Il ne rate jamais les promotions du supermarché.", "Chauve en combinaison jaune, il gagne d'un seul coup."],
      Genos: ["Il parle beaucoup trop longtemps.", "Cyborg blond, il s'est choisi un maître chauve."],
      Tatsumaki: ["On la prend pour une enfant perdue.", "Héroïne n° 2 de la classe S, elle a les cheveux verts et bouclés."],
      Garou: ["Enfant, il prenait toujours le parti des monstres.", "Ancien disciple de Bang, il chasse les héros."],
      King: ["Il passe ses journées à jouer aux jeux vidéo.", "On le croit le plus fort du monde, mais il n'a aucun pouvoir."],
      Fubuki: ["Elle refuse de monter en classe A.", "Blizzard de l'enfer, elle vit dans l'ombre de sa grande sœur."]
    }
  },
  {
    titles: ["Tokyo Ghoul"],
    clues: ["Un rendez-vous amoureux tourne très mal pour un étudiant.", "Certains habitants ne peuvent manger que de la chair humaine."],
    characters: {
      "Ken Kaneki": ["Étudiant timide, il adore les livres.", "Un masque à un œil, et des cheveux devenus blancs."],
      "Touka Kirishima": ["Elle travaille comme serveuse au café Antique.", "Lycéenne à mèche, elle porte un masque de lapin."],
      "Juzo Suzuya": ["Il a des fils rouges cousus sur la peau.", "Jeune enquêteur imprévisible, il se bat avec une faux."],
      "Rize Kamishiro": ["Elle mange beaucoup trop.", "Elle aime lire, et c'est par elle que tout a commencé."]
    }
  },
  {
    titles: ["Code Geass"],
    clues: ["Le Japon a perdu jusqu'à son nom et s'appelle la Zone 11.", "Un lycéen obtient un œil auquel personne ne peut désobéir."],
    characters: {
      "Lelouch Lamperouge": ["Aux échecs, il déplace volontiers son roi en premier.", "Prince exilé, il se cache sous le masque de Zero."],
      "C.C.": ["Elle mange de la pizza à toute heure.", "Sorcière immortelle aux cheveux verts, elle donne le pouvoir des rois."],
      "Suzaku Kururugi": ["Il veut changer le système de l'intérieur.", "Ami du héros, il pilote le Lancelot."],
      "Kallen Stadtfeld": ["Au lycée, elle joue les filles fragiles.", "Rousse, elle pilote le Guren rouge."]
    }
  },
  {
    titles: ["Neon Genesis Evangelion", "Evangelion"],
    clues: ["L'action se passe après une catastrophe au pôle Sud.", "Des adolescents de 14 ans pilotent des géants contre des Anges."],
    characters: {
      "Rei Ayanami": ["Elle vit seule dans un appartement presque vide.", "Cheveux bleus et yeux rouges, elle pilote l'unité 00."],
      "Asuka Langley": ["Elle traite tout le monde d'idiot, parfois en allemand.", "Rousse en combinaison rouge, elle pilote l'unité 02."],
      "Shinji Ikari": ["Il écoute toujours les mêmes morceaux sur son baladeur.", "Il ne doit pas fuir. Son père lui fait piloter l'unité 01."],
      "Misato Katsuragi": ["Son réfrigérateur est plein de bières.", "Elle dirige les opérations et loge deux des pilotes."],
      "Kaworu Nagisa": ["Il fredonne la neuvième symphonie de Beethoven.", "Cinquième enfant, il se lie très vite au pilote de l'unité 01."]
    }
  },
  {
    titles: ["Fairy Tail"],
    clues: ["Chaque membre porte la même marque, à l'endroit de son choix.", "Une guilde de magiciens bruyante détruit tout à chaque mission."],
    characters: {
      "Natsu Dragneel": ["Il est malade dans tous les moyens de transport.", "Chasseur de dragons à l'écharpe blanche, il mange le feu."],
      "Lucy Heartfilia": ["Elle a fui une famille très riche et écrit un roman.", "Elle invoque les esprits avec des clés."],
      "Erza Scarlet": ["Il ne faut pas toucher à son gâteau à la fraise.", "Chevalière rousse, elle change d'armure en plein combat."],
      "Gray Fullbuster": ["Il perd ses vêtements sans s'en rendre compte.", "Magicien de glace, il se dispute toujours avec le héros."],
      "Wendy Marvell": ["Un chat blanc l'accompagne.", "Petite chasseuse de dragons, elle commande le vent et soigne."],
      Zeref: ["Plus il aime la vie, plus il la détruit.", "Mage noir immortel, il a écrit des livres de démons."],
      "Jellal Fernandes": ["Enfant, il a vécu dans une tour avec une amie rousse.", "Cheveux bleus, tatouage rouge sur l'œil droit."]
    }
  },
  {
    titles: ["Black Clover"],
    clues: ["À quinze ans, chacun reçoit un grimoire.", "Un orphelin sans aucune magie veut devenir Empereur-Mage."],
    characters: {
      Asta: ["Il crie beaucoup et s'entraîne encore plus.", "Né sans magie, il a un trèfle à cinq feuilles et de grandes épées."],
      Yuno: ["Il pleurait tout le temps quand il était petit.", "Rival du héros, il maîtrise le vent avec un trèfle à quatre feuilles."],
      "Yami Sukehiro": ["Il passe beaucoup de temps aux toilettes.", "Capitaine du Taureau noir, il fume et manie les ténèbres."],
      "Noelle Silva": ["Elle a longtemps raté sa cible à chaque sort.", "Princesse aux cheveux d'argent, elle utilise l'eau."]
    }
  },
  {
    titles: ["JoJo's Bizarre Adventure", "JoJo no Kimyou na Bouken", "Jojo"],
    clues: ["L'histoire suit une même famille sur plusieurs générations.", "Tout le monde prend la pose, et un esprit se bat à côté de chacun."],
    characters: {
      "Jotaro Kujo": ["Il dit souvent : « Yare yare ».", "Sa casquette se fond dans ses cheveux, et Star Platinum frappe pour lui."],
      "Dio Brando": ["Il a pris la place d'un autre dans une riche famille.", "Vampire blond, il arrête le temps avec The World."],
      "Joseph Joestar": ["Il devine la prochaine phrase de son adversaire.", "Jeune, il se bat avec l'onde. Vieux, il photographie avec Hermit Purple."],
      "Giorno Giovanna": ["Il a un rêve, et n'a pas peur de le dire.", "Jeune gangster de Naples, il donne la vie avec Gold Experience."],
      "Josuke Higashikata": ["Ne dis jamais de mal de ses cheveux.", "Lycéen de Morioh à la banane, il répare tout ce qu'il touche."],
      "Yoshikage Kira": ["Il veut seulement une vie tranquille.", "Employé discret, il est obsédé par les mains."],
      "Jolyne Cujoh": ["Elle est en prison pour un crime qu'elle n'a pas commis.", "Son corps se défait en fil avec Stone Free."]
    }
  },
  {
    titles: ["Re:Zero", "Re Zero kara Hajimeru Isekai Seikatsu"],
    clues: ["Le héros arrive dans un autre monde avec un sac de courses.", "Chaque fois qu'il meurt, il revient en arrière."],
    characters: {
      Rem: ["Elle dit avoir trouvé son héros, même s'il n'est pas de cet avis.", "Servante aux cheveux bleus, elle manie un fléau d'armes."],
      Ram: ["Elle ne mâche pas ses mots, surtout avec le nouveau.", "Servante aux cheveux roses, elle a perdu sa corne."],
      Emilia: ["Elle donne un faux nom lors de la première rencontre.", "Demi-elfe aux cheveux d'argent, elle est candidate au trône."],
      "Subaru Natsuki": ["Il vit en survêtement.", "Il revient d'entre les morts, mais ne peut le dire à personne."],
      Beatrice: ["Elle garde une bibliothèque interdite.", "Petit esprit à grandes couettes blondes en spirale."],
      Echidna: ["Elle invite ses visiteurs à prendre le thé.", "Sorcière de l'Avidité, elle veut tout savoir."]
    }
  },
  {
    titles: ["Sword Art Online", "SAO"],
    clues: ["Dix mille personnes ne peuvent plus se déconnecter.", "Mourir dans ce jeu, c'est mourir pour de vrai."],
    characters: {
      "Kirito Kirigaya": ["Il a testé le jeu avant tout le monde.", "L'Épéiste noir se bat avec deux lames."],
      "Asuna Yuuki": ["Elle cuisine si bien qu'elle invente des sauces.", "On la surnomme l'Éclair, et elle manie la rapière."],
      Sinon: ["Elle joue pour vaincre une peur ancienne.", "Tireuse d'élite aux cheveux bleus, elle utilise la Hécate II."],
      Alice: ["Elle a été emmenée enfant pour avoir touché une terre interdite.", "Chevalière en armure dorée aux cheveux blonds."],
      Yui: ["Elle appelle deux joueurs papa et maman.", "Intelligence artificielle, elle devient une petite fée."]
    }
  },
  {
    titles: ["Frieren", "Sousou no Frieren"],
    clues: ["L'aventure commence quand la quête est déjà finie.", "Une elfe comprend trop tard combien la vie des humains est courte."],
    characters: {
      Frieren: ["Elle collectionne les sorts inutiles.", "Elfe millénaire aux couettes blanches, elle a du mal à se lever."],
      Fern: ["Quand elle boude, elle gonfle les joues.", "Apprentie aux cheveux violets, elle lance les sorts très vite."],
      Stark: ["Il se croit lâche, et ses mains tremblent.", "Guerrier roux à la hache, il a été formé par un nain."],
      Himmel: ["Il demandait toujours des statues bien ressemblantes.", "Héros aux cheveux bleus, il a vaincu le Roi-Démon."],
      Aura: ["Elle compare les forces sur une balance.", "Surnommée la Guillotine, elle commande une armée sans tête."]
    }
  },
  {
    titles: ["Spy x Family", "Spy Family"],
    clues: ["Deux pays rivaux, et une paix qui tient à une école très chic.", "Dans ce faux foyer, chacun cache son vrai métier."],
    characters: {
      "Anya Forger": ["Elle adore les cacahuètes et les dessins animés d'agents secrets.", "Petite fille aux cheveux roses, elle lit dans les pensées."],
      "Yor Forger": ["Sa cuisine est dangereuse, et pas seulement sa cuisine.", "Employée de mairie, elle est aussi une tueuse redoutable."],
      "Loid Forger": ["Il dort mal et prévoit tout.", "Psychiatre le jour, son nom de code est Twilight."],
      "Bond Forger": ["Il a été cobaye dans un laboratoire.", "Gros chien blanc, il voit l'avenir."]
    }
  },
  {
    titles: ["Solo Leveling", "Ore dake Level Up na Ken"],
    clues: ["Des portes s'ouvrent sur des donjons remplis de monstres.", "Le plus faible des chasseurs devient le seul à pouvoir progresser."],
    characters: {
      "Sung Jinwoo": ["Il prend des risques pour payer l'hôpital de sa mère.", "D'un mot, il relève ses ennemis et en fait des ombres."],
      "Cha Haein": ["L'odeur des autres chasseurs la dérange.", "Blonde aux cheveux courts, elle danse avec son épée."],
      Igris: ["Il gardait une salle du trône vide.", "Chevalier rouge, il est devenu une ombre fidèle."],
      Beru: ["Il est né sur l'île de Jeju.", "Roi des fourmis, il vénère son nouveau maître."]
    }
  },
  {
    titles: ["That Time I Got Reincarnated as a Slime", "Tensei Shitara Slime Datta Ken", "Moi quand je me réincarne en Slime", "Slime", "TenSura"],
    clues: ["Un employé de bureau se réveille aveugle dans une grotte.", "Le héros est une petite boule bleue qui fonde une nation de monstres."],
    characters: {
      "Rimuru Tempest": ["Avant, il s'appelait Satoru Mikami.", "Boule bleue, il avale tout et en copie les pouvoirs."],
      "Milim Nava": ["Un peu de miel a suffi à gagner son amitié.", "Très vieille reine-démon, elle ressemble à une fillette aux couettes roses."],
      Veldora: ["Il adore les mangas.", "Dragon des tempêtes, il a été enfermé trois cents ans."],
      Diablo: ["Il supporte mal les autres majordomes.", "Démon noir ancien, il sert son maître avec dévotion."],
      Benimaru: ["Son village a été détruit par les orcs.", "Ogre roux, il commande l'armée et les flammes noires."],
      Shion: ["Personne ne veut goûter ses plats.", "Secrétaire à corne, elle manie une énorme épée."]
    }
  },
  {
    titles: ["KonoSuba", "Kono Subarashii Sekai ni Shukufuku wo"],
    clues: ["Le héros est mort de façon très ridicule.", "Il emporte une déesse inutile dans un monde de jeu de rôle."],
    characters: {
      Megumin: ["Elle s'écroule après un seul sort.", "Magicienne au cache-œil, elle ne connaît que l'explosion."],
      Aqua: ["Elle pleure, boit et fait des tours de foire.", "Déesse de l'eau aux cheveux bleus, elle ne sert pas à grand-chose."],
      Darkness: ["Elle rate tous ses coups.", "Chevalière blonde, elle adore en recevoir."],
      "Kazuma Sato": ["Son meilleur atout est la chance.", "Aventurier en survêtement vert, il vole surtout des culottes."]
    }
  },
  {
    titles: ["Vinland Saga"],
    clues: ["Tout commence en Islande, il y a mille ans.", "Des Vikings envahissent l'Angleterre pendant qu'un garçon prépare sa vengeance."],
    characters: {
      Thorfinn: ["Il finira par rêver d'une terre sans guerre ni esclaves.", "Il sert l'assassin de son père pour pouvoir le défier en duel."],
      Askeladd: ["Sa mère venait du pays de Galles.", "Chef de mercenaires rusé, il a tué le père du héros."],
      Thorkell: ["Il change de camp si le combat est plus beau.", "Géant joyeux, il se bat avec deux haches."]
    }
  },
  {
    titles: ["Berserk"],
    clues: ["Une bande de mercenaires est promise à un grand avenir.", "Une marque au cou attire les démons chaque nuit."],
    characters: {
      Guts: ["Il est né sous un pendu.", "Le Guerrier noir porte une épée plus grande que lui et un bras de fer."],
      Griffith: ["Il veut son propre royaume, à n'importe quel prix.", "Chef aux cheveux blancs, on l'appelle le Faucon."],
      Casca: ["Elle a longtemps détesté le meilleur soldat de la troupe.", "Seule femme à commander dans la Troupe du Faucon."]
    }
  },
  {
    titles: ["Steins;Gate", "Steins Gate"],
    clues: ["Dans un petit appartement d'Akihabara, on se prend pour des savants.", "Un micro-ondes permet d'envoyer des messages dans le passé."],
    characters: {
      "Kurisu Makise": ["Elle nie toujours fréquenter un certain forum.", "Jeune génie rousse, on l'a surnommée Christina."],
      "Rintaro Okabe": ["Il parle au téléphone sans personne au bout du fil.", "Savant fou autoproclamé, il se fait appeler Hououin Kyouma."],
      "Mayuri Shiina": ["Elle coud des costumes et adore le poulet frit.", "Elle dit « Tutturu ! » en entrant."]
    }
  },
  {
    titles: ["Overlord"],
    clues: ["À minuit, les serveurs du jeu auraient dû s'arrêter.", "Le héros est un squelette très puissant, servi par un tombeau entier."],
    characters: {
      "Ainz Ooal Gown": ["Ses serviteurs le croient bien plus malin qu'il ne l'est.", "Roi-Sorcier squelette, il s'appelait Momonga."],
      Albedo: ["Une ligne de sa fiche a été changée au dernier moment.", "Succube en blanc aux ailes noires, elle adore son maître."],
      "Shalltear Bloodfallen": ["Elle complète sa poitrine avec des coussinets.", "Petite vampire en robe, elle garde les premiers étages."]
    }
  },
  {
    titles: ["Mob Psycho 100", "Mob Psycho"],
    clues: ["Un charlatan paie très mal son jeune assistant.", "Un pourcentage monte avec les émotions d'un collégien médium."],
    characters: {
      "Shigeo Kageyama": ["Il rejoint le club de musculation pour plaire à une fille.", "Coupe au bol, il explose à 100 %."],
      "Arataka Reigen": ["Sa technique secrète est une poignée de sel.", "Faux médium en costume, il est pourtant un bon maître."]
    }
  },
  {
    titles: ["Haikyuu", "Haikyu"],
    clues: ["Une équipe de lycée veut retrouver sa gloire passée.", "On y saute très haut au-dessus d'un filet."],
    characters: {
      "Shoyo Hinata": ["Il a découvert sa passion devant une télévision.", "Petit attaquant roux du lycée Karasuno, il veut voler."],
      "Tobio Kageyama": ["On le surnommait le Roi du terrain, et il déteste ça.", "Passeur de génie du lycée Karasuno."],
      "Toru Oikawa": ["Il a un fan-club et aime provoquer.", "Capitaine et passeur d'Aoba Johsai, son service fait peur."],
      "Kei Tsukishima": ["Il se moque des autres et aime les dinosaures.", "Grand contreur blond à lunettes."]
    }
  },
  {
    titles: ["Blue Lock"],
    clues: ["Trois cents lycéens sont enfermés pour n'en garder qu'un.", "On y fabrique l'attaquant le plus égoïste du monde."],
    characters: {
      "Yoichi Isagi": ["Une passe au mauvais moment a changé sa vie.", "Il voit tout le terrain et cherche l'endroit où le but va naître."],
      "Meguru Bachira": ["Un monstre joue avec lui depuis l'enfance.", "Dribbleur joyeux aux mèches jaunes."],
      "Rin Itoshi": ["Il veut dépasser son grand frère.", "Premier du classement, il garde son calme, jusqu'à ce que sa langue sorte."],
      "Seishiro Nagi": ["Il trouve tout fatigant.", "Génie aux cheveux blancs, ses contrôles sont parfaits."],
      "Shoei Barou": ["Il est très maniaque du rangement.", "Il se dit le Roi, et les autres ne sont que des figurants."]
    }
  },
  {
    titles: ["Fate", "Fate stay night", "Fate Zero", "Fate Grand Order", "FGO"],
    clues: ["Sept mages s'affrontent en secret pour un seul vœu.", "Des héros de légende sont invoqués pour gagner le Graal."],
    characters: {
      Saber: ["Elle a très bon appétit.", "Roi des chevaliers, elle manie Excalibur."],
      "Artoria Pendragon": ["Elle a très bon appétit.", "Roi des chevaliers, elle manie Excalibur."],
      Gilgamesh: ["Il traite tout le monde de chien.", "Roi des héros en armure dorée, il ouvre les portes de Babylone."],
      "Rin Tohsaka": ["Élève modèle, elle a un problème avec les machines.", "Magicienne aux couettes noires, elle lance des pierres précieuses."],
      "Jeanne d'Arc": ["Elle a entendu une voix dans son enfance.", "Sainte française, elle protège les siens avec son étendard."],
      "Sakura Matou": ["Elle vient préparer les repas chez un camarade.", "Ruban dans ses cheveux violets, elle vit avec des vers."]
    }
  },
  {
    titles: ["Darling in the Franxx", "DarliFra"],
    clues: ["Des enfants sans parents portent des numéros.", "Il faut être deux, un garçon et une fille, pour piloter un robot."],
    characters: {
      "Zero Two": ["Elle met du miel sur tout ce qu'elle mange.", "Cornes rouges et cheveux roses, elle a un petit nom doux pour son partenaire."],
      Hiro: ["On le prenait pour un prodige, mais il a échoué.", "Code 016, il vole avec une fille à cornes."]
    }
  },
  {
    titles: ["Oshi no Ko"],
    clues: ["Un médecin renaît dans la famille de son idole.", "L'envers du monde du spectacle, avec un meurtre à résoudre."],
    characters: {
      "Ai Hoshino": ["Elle ment si bien qu'elle y croit.", "Chanteuse du groupe B-Komachi, elle a des étoiles dans les yeux et des jumeaux."],
      "Ruby Hoshino": ["Dans une autre vie, elle ne quittait pas l'hôpital.", "Blonde, elle veut être idole comme sa mère."],
      "Aqua Hoshino": ["Il se méfie de tout le milieu du cinéma.", "Blond à l'œil étoilé, il cherche son père pour venger sa mère."],
      "Kana Arima": ["Enfant, elle pleurait sur commande en dix secondes.", "Ancienne enfant star à béret, elle devient chanteuse."]
    }
  },
  {
    titles: ["Sailor Moon"],
    clues: ["Tout commence avec un chat noir qui parle.", "Des écolières se transforment et portent le nom des planètes."],
    characters: {
      "Usagi Tsukino": ["Pleurnicheuse, elle est toujours en retard en classe.", "Blonde à deux chignons, elle punit au nom de la Lune."]
    }
  },
  {
    titles: ["Cowboy Bebop"],
    clues: ["Chaque épisode est une séance, sur fond de jazz.", "Des chasseurs de primes sans le sou vivent dans un vaisseau."],
    characters: {
      "Spike Spiegel": ["Un de ses yeux voit le passé.", "Ancien du syndicat en costume bleu, il pratique le Jeet Kune Do."],
      "Faye Valentine": ["Elle a dormi pendant des dizaines d'années.", "Joueuse endettée en short jaune."]
    }
  },
  {
    titles: ["Dandadan", "Dan Da Dan"],
    clues: ["Elle croit aux fantômes, lui croit aux extraterrestres.", "Un garçon y perd une partie très intime de son corps, et il faut la retrouver."],
    characters: {
      "Momo Ayase": ["Elle rêve d'un homme viril comme un vieil acteur.", "Lycéenne au caractère fort, elle attrape les auras avec ses pouvoirs."],
      "Ken Takakura": ["Il n'a pas d'amis et lit des magazines sur les ovnis.", "On le surnomme Okarun, et Mémé Turbo l'a maudit."]
    }
  },
  {
    titles: ["Hellsing"],
    clues: ["Une organisation protestante protège l'Angleterre.", "Des nazis reviennent avec un bataillon de morts-vivants."],
    characters: {
      Alucard: ["Son nom se lit aussi à l'envers.", "Vampire au grand chapeau rouge, il sert une Anglaise à lunettes."]
    }
  },
  {
    titles: ["Mushoku Tensei", "Jobless Reincarnation"],
    clues: ["Un homme de 34 ans regrette toute sa vie au moment de mourir.", "Il renaît bébé dans un monde de magie, et décide de faire des efforts."],
    characters: {
      "Roxy Migurdia": ["On la prend toujours pour une enfant.", "Magicienne aux tresses bleues, elle est le premier professeur du héros."],
      "Eris Boreas Greyrat": ["Elle frappe d'abord et discute ensuite.", "Jeune noble rousse, elle devient une grande épéiste."],
      Sylphiette: ["Enfant, on se moquait de ses cheveux verts.", "Amie d'enfance aux oreilles d'elfe, elle lance ses sorts sans parler."],
      "Rudeus Greyrat": ["Il vénère son premier professeur.", "Né avec les souvenirs d'une autre vie, il est magicien dès l'enfance."]
    }
  }
];
