// Uitleg met voorlezen (zoals in Fold Manager / X-RDP).
// Houd deze tekst bij bij elke nieuwe functie.
import { speak, stopSpeaking, canSpeak } from "./voice.js";
import { VERSION_TEXT } from "./version.js";
import { ic } from "./icons.js";

export const CHAPTERS = [
  ["Welkom", [
    "Welkom in de GA Gezinsagenda: één agenda voor het hele gezin, op je telefoon, tablet en computer.",
    "Alles wat je toevoegt, zien de andere gezinsleden meteen. De app werkt ook zonder internet; wijzigingen worden verstuurd zodra je weer verbinding hebt. Het bolletje rechtsboven is groen als alles is bijgewerkt.",
    "Tik op een hoofdstuk om het uit of in te klappen; met de twee pijltjes-knopjes bovenaan klap je alles in één keer uit (pijltjes uit elkaar) of in (pijltjes naar elkaar toe). Tik bij een alinea om vanaf daar te laten voorlezen. Met de knoppen bovenin start of stop je het voorlezen en spring je naar het vorige of volgende hoofdstuk.",
    "Ook bij Instellingen zijn de onderdelen uitklapbaar. Helemaal bovenaan, naast het woord Instellingen, staan vier knopjes die altijd in beeld blijven, ook als je naar beneden scrolt: alles uitklappen (pijltjes uit elkaar), alles inklappen (pijltjes naar elkaar toe), de uitleg (vraagteken) en sluiten (kruisje)."
  ]],
  ["Inloggen", [
    "Je logt in met het e-mailadres en wachtwoord die je van de beheerder hebt gekregen, meestal via WhatsApp. Vul ze in en tik op Inloggen. Heb je een Gmail-adres, dan kun je ook tikken op Inloggen met Google.",
    "Met het oogje naast een wachtwoordveld zie je wat je typt. Tik nog een keer om het weer te verbergen.",
    "Wachtwoord vergeten? Vraag de beheerder om een nieuw wachtwoord; die kan het in de app wijzigen en via WhatsApp naar je sturen. Je kunt ook je e-mailadres invullen en tikken op Wachtwoord vergeten, maar die mail komt niet bij elk e-mailadres aan en belandt soms in de spam.",
    "Je eigen wachtwoord wijzig je via Instellingen, Account, Wachtwoord instellen. Firebase vraagt dan je huidige wachtwoord ter bevestiging."
  ]],
  ["Zoeken", [
    "Bovenaan, direct achter Gezinsagenda, staat een klein vergrootglas. Tik erop: het klapt uit tot een zoekveld over de hele breedte. Typ een paar letters, of tik op het microfoontje en zeg wat je zoekt; dat microfoontje staat in elk zoekveld. Met het kruisje maak je het veld leeg, en nog een keer tikken sluit het zoeken weer. De app zoekt dan overal tegelijk: in de titels, notities en locaties van afspraken, in verjaardagen, taken en hun memo's, boodschappen, gezinsleden en feestdagen.",
    "De resultaten staan per soort onder elkaar, met de gevonden letters geel gemarkeerd. Afspraken die nog komen staan bovenaan, oude afspraken lichter eronder. Verjaardagen staan op wie het eerst jarig is.",
    "Tik op een resultaat om het te openen: een afspraak opent op de juiste dag, een taak in de takenlijst, een boodschap in de boodschappenlijst. Afgeschermde afspraken van anderen worden niet doorzocht."
  ]],
  ["De overzichten", [
    "Afdrukken: bovenaan, naast het vergrootglas, staat een printer. Tik erop en kies uit zes mogelijkheden: week, maand of jaar, elk staand of liggend. Het overzicht past altijd op één A4. De week laat per dag de afspraken zien met tijd, locatie en voor wie; de maand is een kalender met de afspraken in de vakjes; het jaar toont twaalf kleine maanden met de verjaardagen, feestdagen en vakanties gekleurd en per maand de bijzondere dagen. Je krijgt de week, maand of het jaar dat in beeld is. Wat je met de vinkjes of filters hebt uitgezet, komt er niet op. Kies in het afdrukvenster een printer, of Opslaan als PDF. Op de iPhone kies je via Delen ook Opslaan in Bestanden.",
    "Onderaan kies je Dag, Week, Maand of Jaar, elk met een eigen icoontje, en daarnaast Taken en Winkel. Met de pijltjes bovenin, of door naar links of rechts te vegen, ga je naar de vorige of volgende periode. Tik op Vandaag of op de datum tussen de pijltjes om terug te gaan naar vandaag.",
    "Met de icoontjes links naast de pijltjes kies je hoe het overzicht eruitziet: het tijdlijn-icoon, het icoon met twee grote blokken voor Uitgebreid, en het icoon met dunne streepjes voor Compact. Bij Dag kies je Tijdlijn, Uitgebreid of Compact. Bij Week, Maand en Jaar kies je Uitgebreid of Compact.",
    "Dag tijdlijn: de afspraken staan als blokken op de uren van de dag. Een rode lijn geeft het huidige tijdstip aan, en afspraken die tegelijk vallen staan naast elkaar. Je kunt een afspraak verslepen: houd hem even vast en schuif hem omhoog naar eerder of omlaag naar later. Standaard loopt de tijdlijn van 7 uur 's ochtends tot 10 uur 's avonds; afspraken daarbuiten komen er automatisch bij. Onder Instellingen, Tijdlijn kies je zelf de uren, of vink je Hele dag tonen aan voor alle 24 uur.",
    "Dag uitgebreid toont elke afspraak als kaart met personen, locatie, notitie en foto's. Dag compact toont één regel per afspraak. In alle drie zie je de locatie en kleine plaatjes van foto's en krabbels. Tik op de locatie om Google Maps te openen, of op een plaatje om het schermvullend te bekijken.",
    "Week compact toont elke afspraak op één regel. Maand compact toont alleen gekleurde bolletjes; Maand uitgebreid toont de titels en daaronder een lijst per dag. Jaar uitgebreid toont onder de kalenders alles per maand.",
    "In het maand- en weekoverzicht tik je op een dag om die dag te openen. In het jaaroverzicht tik je op een maand. Gekleurde dagen in het jaaroverzicht hebben iets op de planning: roze is een verjaardag, oranje een vakantie, en een roze onderstreping een feestdag."
  ]],
  ["Gezinsleden", [
    "Bovenaan staat je eigen agenda met je naam en leeftijd. De andere gezinsleden staan ernaast als rondje met hun pasfoto of beginletter. Het eerste rondje met de poppetjes is Iedereen. Tik op een rondje om alleen de afspraken van die persoon en de gezinsafspraken te zien.",
    "Onder elk rondje staat een vinkje. Haal het vinkje weg om de agenda van die persoon even te verbergen; het rondje wordt dan grijs. Zo houd je overzicht als het druk is. Een afspraak verdwijnt pas als iedereen voor wie hij is, verborgen is; afspraken voor het hele gezin en feestdagen blijven altijd staan. Het vinkje onder Iedereen zet alles in één keer uit of weer aan. Wat je verbergt, onthoudt de app op dit toestel.",
    "Achter het laatste gezinslid, na een dun streepje, staat een rondje met twee pijltjes. Tik erop en er klapt een lijstje uit met extra filters: elke gekoppelde agenda (bijvoorbeeld het schoolrooster of de afvalkalender), Verjaardagen, Feestdagen, Vakanties en Taken met een datum. Haal een vinkje weg om die even uit de agenda te halen; met Alles aan zet je alles in één keer terug. Staat er iets uit, dan staat er een getal bij de pijltjes. Tik ergens anders om het lijstje te sluiten.",
    "Achter Gezinsagenda bovenin staat de naam van jullie gezin. De beheerder vult die in onder Instellingen, Gezinsleden en toegang, bij Naam van het gezin.",
    "Tik nog een keer op het actieve tabblad om dat gezinslid te bewerken: naam, pasfoto, verjaardag, e-mailadres, telefoonnummer en kleur. Met het telefoontje naast het nummer bel je diegene direct. Nieuwe gezinsleden voegt de beheerder toe onder Instellingen, Gezinsleden en toegang.",
    "Een pasfoto maak je met Foto maken direct via de camera, of je kiest er een met Uit galerij. Zoom daarna in met twee vingers of de schuif en verschuif de foto tot het juiste deel in de cirkel staat. Met de twee draaipijltjes draai je de foto een kwartslag linksom of rechtsom.",
    "Met Achtergrond weg haalt de app de omgeving rond het hoofd weg, op je eigen toestel. Met de schuif Minder of Meer regel je live hoeveel er wordt weggehaald. Kies daaronder een achtergrondkleur, of tik op het regenboogrondje voor een eigen kleur. Met Achtergrond terug zie je de gewone foto weer.",
    "Staat er al een foto, dan tik je op Bewerken om hem opnieuw uit te snijden, te draaien of de achtergrond aan te passen. De app bewaart daarvoor de hele foto, dus je kunt ook later nog een ander stuk kiezen."
  ]],
  ["Afspraken", [
    "Tik op de blauwe plusknop en kies Afspraak. Vul een titel en datum in, en een begin- en eindtijd, of vink Hele dag aan. Met t/m maak je een afspraak van meerdere dagen.",
    "Bij Herhalen kies je elke dag, elke week, om de week, elke maand of elk jaar, eventueel tot een bepaalde datum.",
    "Bij Voor wie kies je de gezinsleden. Kies je niemand, dan is de afspraak voor het hele gezin. Is een afspraak voor meerdere personen, dan staan hun rondjes en kleuren op de afspraak.",
    "Bij Wie mag dit zien kies je uit vier mogelijkheden. Hele gezin: iedereen ziet alles. Betrokkenen: alleen de personen die je bij Voor wie hebt gekozen zien alles, de rest ziet Bezet. Alleen bezet: de anderen zien alleen een gestreept blok met het tijdvak. Privé: alleen jij ziet de afspraak, voor de anderen staat er niets. Bij de laatste drie kun alleen jij de afspraak wijzigen. Let op: de hoofdbeheerder kan alles zien en aanpassen, ook afgeschermde en privé-afspraken.",
    "Bij Locatie vul je een adres of plaats in. De locatie staat daarna op de afspraak, in elk overzicht van de dag. Tik erop, of op de knop Maps in het formulier, om Google Maps met de route te openen.",
    "Bij de notitie kun je met Camera direct een foto maken, met Galerij een bestaande foto kiezen, of met Krabbel iets tekenen. Krabbel opent een schermvullend tekenvel: kies een kleur en pendikte, maak een fout ongedaan met de terugpijl, en tik op Klaar. De foto's en krabbels staan daarna klein op de afspraak, ook in het dagoverzicht. Tik op een plaatje om het schermvullend te bekijken; bij meerdere plaatjes veeg je naar links of rechts.",
    "Tik op een afspraak om hem te wijzigen of te verwijderen. Bij verwijderen vraagt de app altijd eerst: weet je het zeker?",
    "Waar vind je de Somtoday-link? Log als leerling in op somtoday.nl in de browser, niet in de app. Ga naar Agenda of Rooster, open Mijn instellingen, soms het tandwieltje, en kies het koppelen met een externe agenda, iCalendar. Kopieer de lange link die begint met https://api.somtoday.nl. Elke leerling heeft een eigen link; met een ouderaccount lukt het niet altijd.",
    "Andere agenda's: bij Google Agenda heet de link Geheim adres in iCal-indeling, te vinden bij de instellingen van de agenda. Bij Outlook publiceer je de agenda via Instellingen, Agenda, Gedeelde agenda's, en kopieer je de ICS-link. Houd je vinger op een link en kies Kopiëren; loopt hij van het scherm af, sleep dan de handgreepjes tot het einde zodat hij helemaal mee gaat.",
    "Agenda koppelen: onder Instellingen, Agenda koppelen, plak je een iCal-link, bijvoorbeeld het rooster uit Somtoday. Geef de koppeling een naam, kies van welk gezinslid de agenda is en wie hem mag zien, en tik op Opslaan en ophalen. De afspraken horen dan bij dat gezinslid: zet je het vinkje onder diens naam uit, dan verdwijnen ze ook uit het overzicht. Kies je bij Wie mag dit zien voor Betrokkenen, dan kies je ook wie er mag meekijken. De afspraken komen in de gezinsagenda en worden elk half uur bijgewerkt zolang de app openstaat op het toestel van degene die de koppeling maakte; met het rondje-pijltje werk je hem direct bij. Lessen die vervallen of verschuiven, worden ook aangepast. Een gekoppelde afspraak wijzig je in de agenda zelf, niet hier; ook anderen kunnen er in de gezinsagenda niets aan veranderen. Met Ontkoppelen haal je de koppeling en al zijn afspraken weer weg. De link zelf is geheim: alleen jij en de hoofdbeheerder kunnen hem zien.",
    "Afspraken uit Google Agenda, Outlook of Apple haal je binnen via Instellingen, Agenda importeren. Kies daar het geëxporteerde agendabestand, kies voor wie de afspraken zijn en wie ze mag zien. Afspraken die er al in staan worden overgeslagen, en een import kun je daar ook weer in één keer verwijderen.",
    "Heb je afspraken geïmporteerd zonder iemand te kiezen, of een agenda gekoppeld met Hele gezin, dan staan ze grijs: ze zijn van niemand. In Instellingen staat dan onder Agenda importeren het blok Grijze afspraken koppelen. Tik op één gezinslid en daarna op Koppelen: alle grijze afspraken krijgen in één keer de kleur van die persoon, en een gekoppelde agenda wordt voortaan ook van die persoon. Ging het mis? Tik op Ongedaan maken, dan staan ze weer op niemand. De afvalkalender blijft altijd van het hele gezin."
  ]],
  ["Verjaardagen", [
    "Vul bij een gezinslid de geboortedatum in; de verjaardag staat dan elk jaar automatisch in de agenda, met de leeftijd die diegene wordt.",
    "Voor opa, oma, familie en vrienden tik je op de plusknop en kies je Verjaardag, of je gaat naar Instellingen, Verjaardagen. Je kunt aangeven bij wie iemand hoort, bijvoorbeeld opa van Jack. Weet je het geboortejaar niet, vink dan Geboortejaar onbekend aan. Je kunt ook een foto toevoegen; die staat dan bij de verjaardag in de agenda.",
    "Onder Instellingen staat de lijst gesorteerd op wie het eerst jarig is. Met het zoekbalkje erboven zoek je op naam, op maand, bijvoorbeeld maart, of op leeftijd; met het kruisje maak je het zoekveld weer leeg."
  ]],
  ["Vakanties", [
    "Tik op de plusknop en kies Vakantie. Vul de bestemming in, de begin- en einddatum, en wie er gaat. Kies je niemand, dan geldt de vakantie voor het hele gezin.",
    "Onder Instellingen, Vakanties staat de vakantietabel met wie, periode, aantal dagen en bestemming. Een lopende vakantie heeft een oranje streep. Vink Ook afgelopen vakanties tonen aan om oude vakanties te zien."
  ]],
  ["Feestdagen", [
    "De Nederlandse feestdagen worden elk jaar automatisch berekend, zoals Pasen, Koningsdag, Hemelvaart, Pinksteren en Kerst. Sinterklaas en Oudejaarsavond zijn overgenomen uit de Weekplanner.",
    "Ook Dodenherdenking, Bevrijdingsdag, Moederdag (tweede zondag van mei) en Vaderdag (derde zondag van juni) worden elk jaar op de juiste dag gezet.",
    "Onder Instellingen, Feestdagen blader je met de pijltjes door de jaren om te zien op welke dag elke feestdag valt. De beheerder kan daar een feestdag verbergen, een eigen feestdag toevoegen voor elk jaar of één jaar, of een eigen feestdag verwijderen."
  ]],
  ["Gezinsleden en toegang", [
    "Onder de naam van het gezin vult de beheerder ook het adres, de postcode, de plaats en het vaste telefoonnummer van het gezin in, en tikt op Gezinsgegevens opslaan. Met het telefoontje bel je het nummer direct.",
    "Alles over gezinsleden en hun toegang staat op één plek: Instellingen, Gezinsleden en toegang. Tik op een gezinslid om naam, pasfoto, verjaardag, e-mailadres, telefoonnummer en kleur te wijzigen. In de lijst zie je meteen of iemand een account heeft en met welke rol.",
    "Als beheerder zie je bij een gezinslid met een e-mailadres het blok Account en rechten. Heeft iemand nog geen account, kies dan een wachtwoord of tik op Bedenk er een, kies de rol en tik op Account aanmaken. Dat geldt ook als er Uitgenodigd, maar nog geen account staat. Er gaat geen e-mail uit: daarna stuur je de inloggegevens direct via WhatsApp door, in een nette tekst met de link, het e-mailadres, het wachtwoord en de stappen om in te loggen.",
    "Er zijn drie rollen. Gezinslid: mag alles toevoegen en wijzigen. Alleen lezen: mag alles bekijken, maar niets toevoegen of wijzigen. Beheerder: mag daarnaast gezinsleden, accounts en feestdagen beheren. Een rol wijzig je in hetzelfde blok; met Toegang intrekken blokkeer je iemand weer.",
    "Accounts die niet bij een gezinslid horen, staan onderaan het blok. Met Ander account toevoegen maak je zo'n los account aan. Met het prullenbakje verwijder je zo'n account: de app vraagt eerst of je het zeker weet. Daarna kan die persoon de agenda niet meer openen.",
    "Wachtwoord vergeten? Als beheerder tik je bij het gezinslid op Wachtwoord wijzigen, of bij een los account op het sleuteltje. Kies een nieuw wachtwoord of tik op Bedenk er een, en tik op Opslaan. Daarna kun je het nieuwe wachtwoord meteen via WhatsApp doorsturen.",
    "Iedereen krijgt een eigen wachtwoord. Met Bedenk er een maakt de app steeds een nieuw, uniek wachtwoord, zoals uil-mus-1005. Kies je een wachtwoord dat je al aan iemand anders hebt gegeven, dan meldt de app dat en kies je een ander. De app onthoudt daarvoor alleen een onherkenbare vingerafdruk van het wachtwoord, niet het wachtwoord zelf, en alleen op het toestel van de beheerder.",
    "De eerste keer dat je een wachtwoord wijzigt of een account verwijdert, opent Google een venster om toestemming te geven met het beheeraccount. Kies daar het beheeraccount en sta het toe. Die toestemming geldt daarna een uur. Een wachtwoord inzien kan niemand, ook de beheerder niet.",
    "Heeft iemand een Gmail-adres, dan kan diegene ook inloggen met Inloggen met Google. Je eigen wachtwoord wijzig je zelf onder Instellingen, Account."
  ]],

  ["Beheerder", [
    "De hoofdbeheerder, het account meersamsung@gmail.com, kan alles zien en aanpassen: ook privé- en afgeschermde afspraken, alle taken, en de naam, pasfoto en het telefoonnummer van iedereen. Alleen de hoofdbeheerder heeft het logboek.",
    "Sommige dingen kan alleen de beheerder doen: gezinsleden toevoegen en verwijderen, de verjaardag en het e-mailadres van een gezinslid wijzigen, de naam van het gezin aanpassen, accounts aanmaken en verwijderen, rollen kiezen, wachtwoorden wijzigen en feestdagen aanpassen.",
    "De naam, de pasfoto en het telefoonnummer van een gezinslid kan alleen die persoon zelf of de superbeheerder wijzigen, ook andere beheerders niet. Andere gezinsleden kunnen wel de kleur van een gezinslid aanpassen, en gewoon afspraken, losse verjaardagen, vakanties, taken en boodschappen toevoegen. Onder Instellingen, Account staat of je beheerder bent."
  ]],
  ["Logboek", [
    "Alleen de superbeheerder, het beheeraccount meersamsung@gmail.com, heeft een logboek. Je vindt het onder Instellingen, Logboek, Logboek openen.",
    "Het logboek houdt alles bij: afspraken, verjaardagen, vakanties, taken, boodschappen en gezinsleden die worden aangemaakt, gewijzigd of verwijderd, accounts die worden aangemaakt of verwijderd, rollen die veranderen, wachtwoorden die worden gewijzigd, de naam van het gezin en de feestdagen, en wie er in- en uitlogt. Bij elke regel staat wie het deed, wanneer, met welk toestel, en bij een wijziging precies wat er veranderde, bijvoorbeeld begin: 10:00 naar 11:00.",
    "Bovenin zoek je op een naam, titel of wijziging, en kies je een persoon, een soort, zoals afspraken of accounts, of een actie, zoals verwijderd. Onderaan laad je oudere regels. Met Exporteren download je wat je ziet als bestand voor Excel.",
    "Omdat alleen de hoofdbeheerder het logboek ziet, staat daar ook bij afgeschermde en privé-afspraken precies wat er is gewijzigd.",
    "Niemand kan een regel in het logboek aanpassen. Alleen de superbeheerder kan regels die ouder zijn dan een jaar wissen; ook dat komt dan in het logboek."
  ]],
  ["Labels en uren", [
    "Op een afspraak plak je een label, zoals School, Werk, Sport, Relax of Vakantie. Open de afspraak en tik onderaan bij Label op het juiste label. Nog eens tikken haalt het label er weer af. In de agenda staat het label als gekleurd woordje achter de titel.",
    "Een gekoppelde agenda, zoals het schoolrooster, kan in één keer een label krijgen. Open bij Instellingen, Agenda koppelen de koppeling en kies het label. Alle afspraken uit die agenda tellen dan mee onder dat label. Vakanties tellen vanzelf mee onder het label Vakantie.",
    "Onderin staat de knop Uren, met het euroteken. Daar zie je alle uren van afspraken met een label, gegroepeerd per label of per gezinslid, met een totaal per groep en voor alles samen. Kies bovenaan week, maand of jaar en blader met de pijltjes. Tik op labels om alleen die mee te tellen; met Alle labels tel je alles. Bij Wie kies je één gezinslid. Afspraken voor de hele dag tellen als dagen, niet als uren.",
    "Met Afdrukken maak je van het overzicht een A4, of sla je het op als PDF. Is het overzicht lang, dan loopt het door op een volgend vel.",
    "De beheerder beheert de labels bij Instellingen, Labels: een naam, een kleur en eventueel een uurtarief. Met een uurtarief rekent het overzicht Uren ook het bedrag uit, per afspraak, per groep en in totaal.",
    "Een label kan ook een privélabel zijn. Kies dan bij Privélabel van een gezinslid, bijvoorbeeld een label Werk Jack van Jack. Alleen Jack en de beheerder zien dan het uurtarief en het bedrag in het overzicht Uren. Anderen kunnen het label wel gebruiken en zien de uren, maar zonder bedrag. Bij een privélabel staat in de lijst een slotje met de naam van de eigenaar."
  ]],
  ["Mijn apps", [
    "Bovenaan, naast de printer, staat het appsicoon: vier vierkantjes. Daarmee open je je andere projecten, zoals UR Urenregistratie, RC Remote Control, FM Fold Manager, FR Fuel Run, DM de dagelijkse mailsamenvatting, BB Bonnenbak en VV Video Viewer. Tik op een tegel en de app opent in een nieuw venster.",
    "Fold Manager is een app op de Android-telefoon. Die start alleen vanaf die telefoon, en pas als daar Fold Manager versie 6.7 of nieuwer op staat. Op een iPhone staat bij FM: alleen op Android.",
    "De superbeheerder beheert de lijst onder Instellingen, Mijn apps. Tik op een app om de afkorting, naam of link te wijzigen, of om hem te verwijderen. Met App toevoegen zet je er een nieuwe bij. Een app zonder link staat er wel, maar opent nog niets. Zet het vinkje Ook zichtbaar voor de andere gezinsleden aan als het hele gezin de app mag zien; anders ziet alleen de superbeheerder hem."
  ]],
  ["Afvalkalender", [
    "Onder Instellingen, Afvalkalender zet je de ophaaldagen van de vuilnisbakken in de agenda. Vul eerst het adres van het gezin in.",
    "Waar vind je de afval-link? Tik op Afvalkalender van de gemeente. Voor Maassluis opent Mijn Kliko: log in met je postcode en huisnummer, open Afvalkalender en tik op ICS agenda abonnement. Houd je vinger op de lange link onder Afvalkalender in iCal-indeling abonneer url en kies Kopiëren. Let op: dat is niet het adres bovenin de browser. De goede link is lang en bevat download.php en wasteCalendarICS. Voor veel andere gemeenten opent Mijn Afvalwijzer; zoek daar naar agenda-abonnement, iCal of toevoegen aan agenda.",
    "Sommige sites, zoals Mijn Kliko, staan niet toe dat een andere website de agenda rechtstreeks ophaalt. De gezinsagenda haalt hem dan automatisch op via een eigen doorgeefluik op het account van de hoofdbeheerder; daar hoef je zelf niets voor te doen.",
    "Tik daarna op Link plakken en plak de link. De koppeling heet Afval, is voor het hele gezin en staat standaard op de avond ervoor om 20:00, met de titel Buitenzetten en het soort afval. Zo weet je wanneer de bak aan de straat moet. Wil je liever de ophaaldag zelf zien, haal dan het vinkje Op de avond ervoor weg.",
    "De afvalkalender wordt automatisch bijgewerkt, net als andere gekoppelde agenda's. Met Afvalkalender aanpassen wijzig of ontkoppel je hem."
  ]],
  ["Taken", [
    "Tik onderaan op Taken. Typ bovenin een taak en tik op het plusje. Tik op het rondje als een taak klaar is.",
    "Een taak is van degene die hem aanmaakt. Alleen de maker kan de taak wijzigen, gezinsleden eraan koppelen of eraf halen, en hem verwijderen. De hoofdbeheerder ziet alle taken en kan ze ook aanpassen.",
    "Tik op een taak en kies bij Voor wie de gezinsleden. Wie je koppelt, ziet de taak daarna ook en mag hem afvinken. Kies je Hele gezin, dan ziet iedereen hem. Kies je niemand, dan ziet alleen jij de taak; er staat dan alleen jij bij. Bij een taak van iemand anders staat van en de naam van de maker.",
    "Typ je bovenin een taak terwijl Iedereen gekozen is, dan is hij voor het hele gezin. Heb je een gezinslid gekozen, dan wordt de taak aan die persoon gekoppeld.",
    "Taken met een datum staan ook in de agenda, als hele-dag-item met een vinkje-icoontje, op de dag dat ze moeten gebeuren. Tik erop om de taak te openen. Afgevinkte taken verdwijnen uit de agenda.",
    "Je kunt een taak ook een datum geven of laten herhalen, bijvoorbeeld elke week. Vink je een herhalende taak af, dan schuift hij door naar de volgende keer.",
    "Net als bij afspraken kun je bij een taak met Camera een foto maken, met Galerij een foto kiezen of met Krabbel iets tekenen. Tik op een plaatje om het schermvullend te bekijken.",
    "Taken waarvan de datum voorbij is, worden rood. Kies je bovenin een gezinslid, dan zie je alleen diens taken en de taken voor iedereen. Afgeronde taken staan onderaan onder Afgerond; daar kun je je eigen afgeronde taken ook in één keer wissen."
  ]],
  ["Boodschappen", [
    "Elke boodschap is van degene die hem op de lijst zet. Typ je hem terwijl Iedereen gekozen is, dan is hij voor het hele gezin; heb je een gezinslid gekozen, dan wordt hij aan die persoon gekoppeld. Tik op een boodschap en kies bij Voor wie de gezinsleden of Hele gezin; kies je niemand, dan ziet alleen jij hem. Bij een boodschap van iemand anders staat van en de naam van de maker. Iedereen die een boodschap ziet, kan hem in het mandje leggen; alleen de maker en de hoofdbeheerder kunnen hem wijzigen of verwijderen.",
    "Wat kost dit lijstje? is uitklapbaar. Ingeklapt zie je meteen het goedkoopste totaal en bij welke supermarkt; tik erop om alle winkels te zien. De app onthoudt of je het open of dicht wilt.",
    "Tik onderaan op Boodschappen. Typ wat er gehaald moet worden; tijdens het typen stelt de app voor wat je eerder op de lijst had. Met plus en min pas je het aantal aan.",
    "Met de barcodeknop scan je een product met de camera. De app zoekt naam, merk, inhoud en foto op in Open Food Facts. Lukt de camera niet, typ dan de cijfers van de barcode in.",
    "Bij elk product staat de laagste prijs en bij welke supermarkt. Onderaan zie je wat het hele lijstje kost bij elke supermarkt, de goedkoopste bovenaan. Tik op een product voor de prijzen bij alle supermarkten, met een link naar hun webwinkel.",
    "De prijzen komen uit de open gegevens van Checkjebon.nl en worden eens per drie dagen opgehaald. Het is een schatting: bij algemene woorden kan de app een ander product kiezen. Met een merk, inhoud of gescande barcode wordt het preciezer. Aanbiedingen staan er niet in; onder Aanbiedingen bekijken open je de folder van elke supermarkt.",
    "Vink af wat in je mandje ligt. Onder In het mandje staat alles wat je al hebt; met Mandje leegmaken haal je het van de lijst."
  ]],
  ["Stembesturing", [
    "Tik bovenin op de microfoon en spreek je opdracht in. De app voert hem uit en antwoordt hardop.",
    "Afspraak maken: zeg bijvoorbeeld afspraak tandarts morgen om 10 uur, of zwemles voor Jack woensdag om half 4. Het formulier opent ingevuld; controleer het en zeg opslaan of tik op Opslaan.",
    "Verjaardag of vakantie: zeg verjaardag van oma 12 maart 1948, of vakantie naar Frankrijk van 19 tot 26 december.",
    "Bladeren: zeg vandaag, morgen, volgende week, vorige maand, dagoverzicht, weekoverzicht, maandoverzicht of jaaroverzicht. Zeg toon Sabine of toon iedereen om van tabblad te wisselen.",
    "Vragen: zeg wat staat er vandaag, wat staat er morgen, wat staat er deze week, wie is er binnenkort jarig, of wanneer is Jack jarig.",
    "Lijstjes: zeg zet melk en brood op de boodschappenlijst, wat staat er op de boodschappenlijst, taak stofzuigen voor Jack zaterdag, of welke taken.",
    "Verwijderen: zeg bijvoorbeeld verwijder tandarts morgen. De app noemt de afspraak en vraagt om je codewoord; pas als je dat zegt, wordt hij verwijderd. Het codewoord stel je in bij Instellingen, Stembediening.",
    "Verder: uitleg, instellingen, opslaan en sluiten.",
    "Inspreken in tekstvelden: in elk tekstveld, zoals een titel, notitie, taak of boodschap, staat rechts een klein microfoontje. Tik erop en spreek; de tekst komt in het veld en wat er al stond blijft staan. Tik nog een keer om te stoppen.",
    "Op een iPhone werkt stembesturing in Safari; Siri moet dan aan staan. Op Android gebruikt de app de spraakherkenning van Google."
  ]],
  ["Op je beginscherm", [
    "Zet de gezinsagenda op je beginscherm, dan opent hij als een gewone app. Op de iPhone: open de site in Safari, tik op de deelknop en kies Zet op beginscherm. Op Android: open de site in Chrome, tik op de drie puntjes en kies App installeren.",
    "Na een update de app één keer helemaal sluiten en opnieuw openen, dan heb je de nieuwste versie."
  ]],
  ["Over deze app", [
    VERSION_TEXT + ".",
    "Bedankt voor het gebruiken van de gezinsagenda. Heb je een idee of loop je ergens tegenaan? Stuur dan feedback met de knop hieronder."
  ]]
];

let reading = false, idx = 0, paras = [];

const openCh = i => { const d = paras[i]?.closest("details"); if (d && !d.open) d.open = true; };
function mark(i) {
  openCh(i);
  paras.forEach((p, n) => p.classList.toggle("reading", n === i));
  paras[i]?.scrollIntoView({ behavior: "smooth", block: "center" });
}
function setBtn() {
  const b = document.querySelector("#helpPlay");
  if (b) b.innerHTML = reading ? `${ic("stop")}<span>Stop</span>` : `${ic("play")}<span>Voorlezen</span>`;
}
async function readFrom(i) {
  stopSpeaking(); reading = true; setBtn();
  const token = (readFrom.token = (readFrom.token || 0) + 1);
  for (idx = i; idx < paras.length; idx++) {
    if (!reading || token !== readFrom.token) return;
    mark(idx);
    await speak(paras[idx].dataset.say || paras[idx].textContent);
  }
  if (token === readFrom.token) stopReading();
}
export function stopReading() {
  reading = false; stopSpeaking(); setBtn();
  paras.forEach(p => p.classList.remove("reading"));
}
const chapterStart = c => paras.findIndex(p => +p.dataset.ch === c);
function jump(dir) {
  const cur = +(paras[idx]?.dataset.ch ?? 0);
  const c = Math.min(CHAPTERS.length - 1, Math.max(0, cur + dir));
  idx = chapterStart(c);
  if (reading) readFrom(idx); else { mark(idx); setTimeout(() => paras[idx]?.classList.remove("reading"), 1200); }
}

/** Vult en opent het uitlegvenster. */
export function openHelp(dlg) {
  const body = dlg.querySelector("#helpBody");
  body.innerHTML = CHAPTERS.map(([t, ps], c) => `<details class="fold help-ch" data-ch="${c}"${c === 0 ? " open" : ""}><summary><span>${c + 1}. ${t}</span></summary>${ps.map(p => `<p data-ch="${c}">${p}</p>`).join("")}</details>`).join("") +
    `<div class="help-foot"><a class="btn" href="mailto:?subject=${encodeURIComponent("Feedback GA Gezinsagenda")}">${ic("mail")}Feedback sturen</a><small>${VERSION_TEXT}</small></div>`;
  paras = [...body.querySelectorAll("p")];
  idx = 0;
  // uitklappen / inklappen: de knopjes staan bovenin de balk
  dlg.querySelector(".help-bar").onclick = e => {
    const all = e.target.closest("[data-all]");
    if (all) body.querySelectorAll("details.help-ch").forEach(d => d.open = all.dataset.all === "1");
  };
  body.onclick = e => {
    const p = e.target.closest("p[data-ch]");
    if (p && canSpeak()) readFrom(paras.indexOf(p));
  };
  dlg.querySelector("#helpPlay").onclick = () => reading ? stopReading() : readFrom(idx);
  dlg.querySelector("#helpPrev").onclick = () => jump(-1);
  dlg.querySelector("#helpNext").onclick = () => jump(1);
  dlg.querySelector("#helpPlay").classList.toggle("hidden", !canSpeak());
  dlg.addEventListener("close", stopReading, { once: true });
  setBtn();
  dlg.showModal();
  body.scrollTop = 0;
}
