// Session codes read "adjective-creature-verb-things". Every list has exactly 512 words (9 bits each).
// Changing a list makes old and new versions of the page disagree about which codes are valid.

export const adjectives = `
able aged agile amber ancient angry antique arcane ardent armored ashen astral awkward azure baffled
bald balmy banished battered bearded beastly bewitched bitter blazing blessed blighted blistered
bloated blooming blue blunt blurry blushing boastful bold bony bored bossy bouncy brash brave brazen
breezy bright briny brisk bristly brittle broken bronze brooding brutal bubbly bumbling burly
burning busy calm candid canny careless caustic cautious cavernous celestial charmed charred chatty
cheeky cheerful chilly chivalrous chosen chubby chummy clammy clanking clever cloaked cloudy clumsy
coarse cobalt cold colossal comely cosmic cowardly cozy cracked crafty cranky crazed creaky creepy
crimson crisp crooked crude cruel crumbly crusty cryptic crystal cunning curious curved cynical
dainty damp dapper daring dark dashing dazed dazzling deadly decayed deep defiant delirious demonic
dented devious dim dire dirty dismal distant divine dizzy doomed doting doubtful dour draconic
dramatic dreadful dreamy drenched drowsy dry dusky dusty eager earnest earthen earthy eerie elder
eldritch elegant elfin elusive ember emerald empty enchanted endless epic ethereal evil exalted
exiled faceless faded faint fair faithful fallen famished famous fancy fearless feathered feeble
feisty festive feverish fickle fiendish fierce fiery filthy flaky flaming flashy fleeting flimsy
floating floppy flying foggy foolish forgotten formal foul fragile frantic freckled frenzied fresh
friendly frosty frozen frugal fumbling funny furious furry furtive fussy gallant gaudy gaunt gentle
ghastly ghostly giddy gifted gilded glacial gleaming gleeful gloomy glorious glowing glum gnarled
golden graceful grand grateful gray greasy greedy green grim grimy grinning gritty grizzled groggy
grotesque grouchy gruff grumpy gullible haggard hairy hallowed handsome handy hapless happy hardy
harmless harsh hasty haughty haunted hazy headless hearty heavy hexed hidden hideous hissing hoarse
hollow holy homely honest hooded horned horrid howling huge humble humming hungry husky idle
immortal impish indigo infamous infernal inky iron ironclad itchy ivory jaded jagged jaunty jealous
jittery jolly jovial jumbled jumpy keen kindly kooky lanky lavish lawful lazy lean leathery
legendary limping lively lofty lonely lost lousy loyal lucky luminous lunar lurking mad magic
majestic marbled masked massive mean meek mellow melting merciful merry mighty mild mischievous
misty moaning moldy molten moody moonlit mossy mournful muddy muffled mumbling murky muscular musty
muted naive nameless narrow nasty nautical neat nervous nimble noble nocturnal noisy nosy numb nutty
oaken obscure odd old ominous opal ornate outlawed pale patient peaceful pearly peculiar peppery
perky pesky petty phantom pious plaid plucky poetic pointy polite pompous prancing prickly primal
pristine prophetic proud prowling pungent puny purple puzzled quaint quarrelsome queasy quiet quirky
ragged raging rambling rancid rapid raspy rattling raucous raving reckless red regal restless
reveling rich roaming roaring robust rogue roguish rosy rotten rotund rough rowdy royal rude rugged
runic rusty ruthless sacred sad salty sandy sapphire sardonic sassy savage scaly scarlet scarred
scheming scorched scowling scrappy scrawny screaming scruffy secret serene shabby shadowy shaggy
shaky shameless sharp shifty shiny shivering shrewd shrieking shy sickly silent silken silly silver
singing sinister skittish sleek sleepy slender slimy slippery sloppy slow sluggish sly smelly
smiling smoky smug snarling sneaky snoring snowy soggy solar solemn somber sooty sorrowful sour
sparkling spectral speedy spicy spiky spiteful splendid spooky
`.trim().split(/\s+/)

export const creatures = `
acolyte adept adventurer airship alchemist alligator ancestor angel ankheg antelope ape apprentice
arachnid archdruid archmage armadillo armorer artificer assassin astrologer auroch axolotl baboon
badger baker bandit banshee barbarian baron baroness barrel basilisk bat bear beaver bee beetle
beggar behir berserker bishop bison blacksmith boar bodyguard boggart bookworm bouncer brawler
brewer brigand broom brownie brute buccaneer buffalo bulette bull bullywug burglar butcher butler
buzzard camel candlemaker captain caravan cardinal carpenter cartographer caterpillar cauldron
cavalier centaur centipede champion changeling chanter chaplain charlatan chicken chieftain chimera
chuul cloaker cobbler cobra cockatrice commander condor conjurer cook corsair couatl cougar courier
courtier coyote crab crane cricket crocodile crone crow crusader cryptkeeper cultist cutpurse
cyclops dancer deer demon devil dinosaur diviner djinni dog dolphin donkey doppelganger dove dragon
dragonborn dragonling dragonslayer drake dreamer drider drifter drow druid drummer dryad duchess
duck duelist duergar duke dungeoneer eagle earl eel efreeti elemental elephant elf elk emissary
emperor empress enchanter enforcer envoy ettin evoker executioner exile explorer falcon falconer
familiar farmer faun fencer ferret ferryman fiddler fighter firefly fisher flumph fool footpad
forager forester fox friar frog gambler gardener gatekeeper gazelle gecko general genie ghast ghost
ghoul giant gladiator gnoll gnome goat goblin goose gorgon gorilla governor gravedigger grick
griffon grimlock guard guardian guide guildmaster gunslinger hag hamster harlequin harper harpy hawk
healer hedgehog hedgewitch hellhound henchman herald herbalist hermit hero hexblade highwayman hippo
hippogriff hireling hobgoblin homunculus horse hound housecat hunter huntress hydra hyena
illusionist imp innkeeper inquisitor inventor invoker jackal jackalope jackalwere jailer janitor
jester jeweler judge keeper kelpie kenku king kitten knave knight kobold kraken lackey lamia lamprey
lancer lich lieutenant lion lizard lizardfolk lobster locksmith lookout lord lurker lynx mage
magician magistrate mammoth manticore mantis marauder mariner marshal mason mastiff matriarch mayor
medusa mendicant mercenary merchant mermaid merrow messenger mimic miner minion minotaur minstrel
monarch mongoose monk monkey moose moth mule mummy musician mustang mystic naga navigator
necromancer newt nightmare noble nomad nymph ocelot ogre oni ooze oracle orc orphan ostrich otter
outlaw outrider overlord owl owlbear ox painter paladin panther parrot patriarch peacock pegasus
pelican penguin peryton philosopher phoenix pig pirate pixie plowman poacher poet pony porcupine
priest priestess prince princess prisoner prophet protector puppet python quartermaster queen rabbit
raccoon raider rakshasa ranger rat raven reaper rebel recluse reindeer remorhaz revenant rhino rider
roc rogue rooster roper ruffian rustler saboteur sage sahuagin salamander satyr scarecrow scavenger
scholar scorpion scoundrel scout scribe sculptor seahorse seal seer sentinel serpent shaman
shapeshifter shark sheep shepherd sheriff shieldmaiden shopkeeper shrieker siren skeleton skunk
slime slug smith smuggler snail snake soldier soothsayer sorcerer sorceress sparrow specter
spellblade spellthief spider spirit sprite spy squid squire squirrel stag stalker steward stirge
stork stranger strategist swan swindler swordsman tabaxi tailor tavernkeeper templar thief thug
tiefling tiger tinker toad torchbearer tortle tracker trader traitor trapper traveler treant tribune
trickster triton troglodyte troll troubadour turkey tyrant unicorn urchin usurper vagabond valkyrie
vampire vanguard vendor viper viscount visionary vulture wanderer warg warlock warlord warrior wasp
watchman weasel weaver werebear wererat werewolf whale wight wizard wolverine wombat woodcutter
woodsman worg wraith wrestler wyrm wyrmling wyvern yeti zealot zebra
`.trim().split(/\s+/)

export const verbs = `
abandons abducts absorbs accuses admires adopts adores ambushes amuses annoys anoints appraises
arranges arrests attacks auctions avenges avoids awaits awakens bakes banishes barters bashes basks
befriends begs bends berates besieges betrays bewitches bites blames bleaches blesses blinds blocks
boasts boils bombards bothers bounces braids brandishes breaks brews bribes broils bruises brushes
builds bullies bumps burns buttons buys cages calls calms captures carves casts catches challenges
champions charges charms chases cheats checks cheers chews chills chisels chooses chops claims
clasps claws cleans climbs cloaks clobbers clones clutches coaxes coddles combs comforts commands
compares conceals condemns confronts conjures conquers consoles consults consumes contains cooks
corners corrupts counts courts covers covets crafts craves creates crowns crumbles crushes cuddles
curses cuts dangles dares dazzles deceives decorates defeats defends defies delays delivers demands
despises destroys detects devours digs dips disarms discovers disguises dislikes dispels disturbs
divides dodges drags drains draws dreads drenches drinks drives drowns ducks duels dunks dusts dyes
echoes elects embarrasses embraces employs empties enchants endures engraves enjoys enlists enrages
entangles entertains envies equips escapes escorts evades examines exchanges exhales exhumes exiles
expects explains explores extinguishes fears feeds ferments fetches fights files finds finishes
fixes flanks flattens flatters fleeces flings flips floats flogs flusters folds follows forbids
forges forgets forgives fortifies freezes fries frightens frosts fumbles gambles gathers gazes glues
gnaws gobbles grabs grapples grates greases grills grinds grips grooms grows guards guesses gulps
guzzles hails hammers handles harasses hatches hates hauls haunts heals hears heats helps herds
hexes hides hijacks hits hoards holds honors hugs hunts hurdles hurls ignites ignores imitates
impales impresses imprisons infuses inherits inks inspects inspires insults interrogates invades
invites invokes jabs jails jinxes jostles judges jumps keeps kicks kidnaps kisses kneads knocks
launches leads leaps learns levitates licks likes litters loads loathes locates locks loots loves
lures magnifies makes marches marries mashes mends mimics mines misplaces mixes mocks mops mounts
mourns moves muddles munches musters needs nibbles notices nudges nurses obeys observes offers oils
opens orders outruns outsmarts outwits packs paints pardons parries pats paves peels pelts pets
pickles picks pierces pilfers plants plays pleases plows plucks plunders poaches pokes polishes
ponders possesses pounds pours praises prods protects provokes prunes pulls punches purifies
purloins pursues pushes puzzles quenches questions raises ransacks ransoms reads recalls recruits
refuses releases remembers repairs repels rescues resists restores resurrects retrieves reveals
reveres rides ripens rivals roasts robs rolls rouses rows ruins rummages sacks saddles salts salutes
salvages sands scalds scares scatters scolds scorches scorns scrapes scratches scribbles scrubs
seals searches seasons seizes sells senses serenades serves sews shakes shares sharpens shatters
shaves shelters shields shoots shuffles shuns sings sinks skewers skins slashes slays sleds slices
smacks smashes smears smites smokes smothers smuggles snatches sniffs snubs soothes spears spices
spies spills spins splashes spoils sprays squashes squeezes stabs stacks startles steals steams
steers stirs stitches stomps strikes stuffs stuns summons surprises surrounds swaps sweeps swings
tackles tames tastes taunts teaches threatens throws tickles tosses tracks trades tramples
transforms traps treasures tricks trims trusts unlocks unmasks unties vanquishes visits warms warns
watches weaves weighs wields worships wrangles
`.trim().split(/\s+/)

export const things = `
acorns airships almanacs altars amulets anchors anvils aprons arches armor arrows artifacts ashes
axes bagels bagpipes balconies ballads balloons bananas bandages banners barnacles barrels
barricades baskets bathtubs battlements beads beans beards beds beehives beets bellows belts benches
berries biscuits blankets blossoms boats bolts bones bonfires bonnets books boots boulders bowls
bows bowstrings boxes bracelets brambles bread breeches bricks bridges bridles brooches brooms
bubbles buckets bucklers buckles bugles bundles burrows buttons cabbages cabins cages cakes caltrops
candles cannons canoes canyons capes caravans cards carriages carrots carts castles catacombs
catapults cauldrons caves cellars chains chairs chalices chalk chandeliers charcoal chariots charms
cheese cherries chestnuts chests chimneys chisels cider cinders citadels clams cloaks clocks clouds
clovers clubs coal cobwebs coconuts coins collars comets compasses contracts cookies corks corn
corridors cottages cradles craters crates crickets crossbows crossroads crowbars crowns crumbs
crypts cucumbers cupcakes cups curtains cushions cutlasses cymbals daisies dandelions darts deserts
diadems diamonds diaries docks doors doorways doughnuts drawbridges dreams drums dungeons eggs
elixirs embers emeralds engines feathers fences ferns fiddles figs fireballs firewood flagons flags
flails flames flasks flowers flutes forges fortresses fossils fountains furnaces gardens garlands
garnets gates gauntlets gemstones geysers gingerbread glaciers gloves glyphs goblets gold gongs
grapes graves gravestones graveyards grimoires grottoes gumdrops halberds hammocks handkerchiefs
harbors harmonicas harnesses harpoons harps hats haystacks hedges heirlooms helmets herbs hills
honey honeycombs hoods hooks horns horseshoes hourglasses icebergs icicles idols incense ink
inkwells inns ivy jackets jars javelins jellies jewels jugs kazoos kegs kettles keyholes keys kites
knives knots labyrinths ladders ladles lagoons lakes lanterns lasagna lassos lava leaves ledgers
leeks lentils letters levers libraries lightning lilies limericks lockpicks locks logs loot
lullabies lutes maces mandolins maps marbles markets marshes masks mead meadows meatballs medallions
melons meteors midnight mirrors mittens moats monoliths monuments moonbeams mops muffins mugs
mushrooms mustaches mutton nails napkins needles nests nets noodles notebooks nuggets oars oats
obelisks olives omelets omens onions orbs orchids ores organs ornaments ovens pails pancakes
pantaloons pants papayas parades parchment parsnips pastries peaches peanuts pearls pears pebbles
pendants pestles pianos pickaxes pickles pies pillars pillows pitchforks plates plums poems poetry
portals portraits potatoes potions pots pouches prisms prophecies puddles pumpkins puppets puzzles
pyramids quests quills quivers radishes rafts rainbows raisins ramparts rapiers recipes relics
riddles rings rituals rivers robes roofs ropes roses rubies rugs ruins runes saddles sails salads
salt sandals sandwiches sapphires sausages scabbards scales scarves scepters scimitars scrolls
scythes seashells secrets seeds shadows shawls shields shipwrecks shoes shovels shrines shrubs
sickles silk silver skulls sleighs slings slippers snowballs soap socks songs souffles soup spatulas
spears spellbooks spells spices spikes spires spoons springs staffs stairs stars statues steaks
steel sticks stilts stockings stones stools storms strawberries swamps sweaters swords syrup tables
tambourines tankards tarts taverns teacups teapots teeth temples tents thorns thrones thunder tiaras
toast tomatoes tombs tomes tongs toothpicks torches towels towers trapdoors treasures treaties trees
trenches tridents trinkets trophies trousers trumpets trunks tulips tunics tunnels turnips umbrellas
valleys vases vaults vegetables velvet villages vines violins volcanoes waffles wagons walnuts
warhammers waterfalls watermelons waves wells wheels whips whistles wigs windmills windows wine
wreaths
`.trim().split(/\s+/)
