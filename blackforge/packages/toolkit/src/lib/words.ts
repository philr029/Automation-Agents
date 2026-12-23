/** Word list written for BLACKFORGE: short, common, easy to spell. Duplicates are removed at load. */
const raw = `acorn actor adapt adobe agent album alert algae alley almond alpine amber anchor angle ankle antler apple apron arbor arcade arch arena armour arrow artist aspen atlas atom attic autumn avenue awning axle
bacon badge bagel baker balcony ballad bamboo banjo banner barley barn barrel basil basin basket beach beacon beaver bench berry bicycle birch biscuit bishop blanket blender blossom boat bonnet border bottle boulder bramble brass bread breeze brick bridge broom brush bucket buffalo bugle burrow butter button
cabin cable cactus camel camera canal candle canoe canvas canyon carbon cargo carpet carrot castle cedar cellar cello cement chalk chapel cherry chess chimney cider cinema circle citrus clay cliff cloak clock clover coast cobalt cocoa coffee collar comet compass copper coral corner cotton cougar cradle crane crater crayon cricket crystal cushion cactus
dagger dahlia dairy daisy dancer dawn deck delta denim desert desk dial diamond dinner dolphin donkey door dove dragon drawer drift drum duck dune dusk dynamo
eagle earth easel echo eclipse elbow elder elm ember emerald engine envelope epic escort estate evening
fabric falcon farm feather fence fennel fern ferry fiddle field fig finch fjord flag flame flannel flask flint flute foam folder forest fossil fountain fox frame freckle frost fudge funnel furnace
gable galaxy gallery garage garden garlic garnet gate gazelle geyser ginger giraffe glacier glass glider globe glove goblet goose granite grape gravel grove guitar gully gypsum
habit hammer hammock harbour harp harvest hatch hawk hazel hedge helmet heron hickory hill hinge hive hollow honey hoof horizon horse hotel hound hummus hurdle husky
icicle igloo indigo ink inlet iris iron island ivory ivy
jacket jaguar jam jasmine jelly jersey jewel jigsaw jockey journal jug jungle juniper
kayak kennel kernel kettle keyhole kiln kingdom kiosk kitchen kite kiwi knapsack knee knight knot koala
label ladder ladle lagoon lake lantern larch lasso lattice laundry lava lavender leaf ledger lemon lens leopard lever library lichen lilac lily lime linen lion lizard lobster locket loft lotus lumber lunar lute lynx
magnet magpie mallet mango mantle maple marble market marsh mast meadow medal melon mercury mesa meteor midnight mill mineral mint mirror mitten moat molar monkey moon moose morning mosaic moss motor mountain muffin mulberry museum mustard
napkin nautical nebula necklace needle nest nettle nickel night noodle north notebook nougat nugget nutmeg
oak oasis oat ocean octave office olive onion opal orange orbit orchard orchid organ osprey otter oven owl oxygen oyster
paddle palace palm pancake panda panther paper parade parcel parrot parsley pasture patio peach peanut pebble pelican pencil penguin pepper piano picnic pigeon pillow pilot pine pirate pistachio planet plank plaster plaza plum pocket poem polar pond pony poplar poppy porch postcard potato pottery prairie prism puddle puffin pumpkin puppet puzzle pyramid
quail quarry quartz quill quilt quiver
rabbit radar radish raft railway rainbow raisin ranch raven razor reef ribbon rice ridge ring river robin rocket roof rope rosemary rowan rubber ruby rudder rug rye
saddle saffron sailor salad salmon salt sand sandal sapphire satchel saturn sauce scarf school scooter scroll seagull seal season shadow shed shelf shell shepherd shield shovel shrimp signal silk silver skate sketch slate sleet slipper smoke snail snow socket sofa soup spade sparrow sphinx spice spider spinach spiral spoon spruce squash squirrel stable stadium stamp starling statue steam steel stone stork storm stove straw stream summer summit sunset swan swift syrup
table tablet tailor tango tapestry tavern teapot temple tennis tent terrace thimble thistle thunder ticket tide tiger timber toast tomato topaz torch tortoise tower tractor trail train treasure trellis trophy trout trumpet tulip tundra tunnel turbine turnip turtle twig
umbrella unicorn urchin
valley vanilla vase velvet verse vessel viaduct village vine vinegar violet violin volcano voyage vulture
waffle wagon walnut walrus waltz warden water wave weasel weather whale wheat wheel whistle willow window winter wizard wolf wombat wool workshop wren wrench
yacht yarn yellow yoghurt zebra zenith zephyr zigzag zinc zipper`;
export const WORDS: readonly string[] = [...new Set(raw.split(/\s+/).filter(Boolean))];
