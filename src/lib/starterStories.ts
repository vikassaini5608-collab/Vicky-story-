import { DEFAULT_NARRATION_PERSONA, type StoryDocument } from "../types/story.ts";

export function createStarterDocuments(): StoryDocument[] {
  const now = Date.now();

  const hindiStory: StoryDocument = {
    id: "starter-hindi-train",
    title: "रात की आख़िरी गाड़ी",
    content: `पहाड़ी स्टेशन पर कोहरा इतना घना था कि प्लेटफ़ॉर्म की पीली बत्तियाँ भी धुँधले जुगनुओं जैसी लग रही थीं। घड़ी की सुई ठीक ग्यारह बजकर पैंतालीस मिनट पर ठहरी हुई थी, और दूर से आती हवा में गीली मिट्टी और चीड़ के पेड़ों की खुशबू घुली थी।

स्टेशन मास्टर हरिहर बाबू ने अपनी पुरानी लालटेन उठाई और पटरियों के किनारे तक चलकर आए। आज रात की आख़िरी पैसेंजर गाड़ी बारह बजे आने वाली थी, लेकिन पूरे प्लेटफ़ॉर्म पर एक भी यात्री दिखाई नहीं दे रहा था। तभी बेंच के सबसे आख़िरी कोने से किसी के धीमे कदमों की आहट सुनाई दी।

"क्या यह गाड़ी देवगढ़ तक जाएगी?" एक शांत, गहरी आवाज़ कोहरे के पार से आई।

हरिहर बाबू चौंके और लालटेन थोड़ी ऊँची की। सामने एक लंबा यात्री खड़ा था, जिसने पुराना ऊनी ओवरकोट पहन रखा था और हाथ में पीतल के तालों वाला एक छोटा-सा चमड़े का संदूक थामे था। उसकी आँखों में थकान नहीं, बल्कि किसी अधूरे वादे को पूरा करने की बेचैनी थी।

"देवगढ़ जाने वाली तो यही आख़िरी गाड़ी है साहब," हरिहर बाबू ने कहा, "मगर इस मौसम में वहाँ कोई उतरता नहीं। बरसों से पुराना डाकबँगला बंद पड़ा है।"

यात्री हल्का-सा मुस्कुराया। "बंद दरवाज़े अक्सर उसी के इंतज़ार में रहते हैं जिसके पास सही चाबी हो। मैं तीस साल बाद लौट रहा हूँ, हरिहर बाबू।"

उसी पल घाटी के दूसरे छोर से रेल की लंबी सीटी गूँजी। कोहरे की दीवार को चीरती हुई एक चमकदार रोशनी धीरे-धीरे स्टेशन की ओर बढ़ने लगी, और हरिहर बाबू को अचानक याद आया कि तीस साल पहले ठीक ऐसी ही एक धुँधभरी रात में किसी ने उनसे यही बात कही थी।`,
    createdAt: now - 3600_000,
    updatedAt: now - 1800_000,
    lastSegmentIndex: 0,
    playbackSpeed: 1.0,
    engineMode: "online-gemini",
    geminiModel: "gemini-3.8-flash-lite-tts",
    geminiVoice: "Charon",
    personaStyle: DEFAULT_NARRATION_PERSONA,
    offlineVoiceUri: "",
  };

  const englishStory: StoryDocument = {
    id: "starter-english-lighthouse",
    title: "The Lighthouse Keeper's Ledger",
    content: `For twenty-seven winters, Arthur kept two ledgers at the top of the basalt tower. The first belonged to the maritime board: barometric pressure, kerosene levels, the exact minute the Fresnel lens began its slow sweep across the strait. The second stayed locked inside a cedar drawer beneath the chart table, bound in salt-stiffened canvas.

On the night the November gale sheared the telegraph line from the headland, Arthur opened the second ledger for the last time. Outside, rain struck the lantern glass like gravel thrown by impatient hands. Far below, the tide hammered the stone steps with a steady, rhythmic weight that shook the brass compass on his desk.

Every entry in the hidden book recorded a ship that never appeared in the harbor registry. Vessels glimpsed for three rotations of the beam before vanishing into the white squall; fishing sloops whose lanterns answered his signal from waters too shallow for any keel. He had never spoken of them to the supply boat crew. Men who live too long beside fog learn quickly which truths sound like madness on dry land.

Then, at half past two, the foghorn fell silent. In the sudden hush between gusts, Arthur heard something impossible: the clear, deliberate toll of a bronze ship's bell rising directly from the cove below. He picked up his storm lamp, paused a breath at the iron stairwell, and began the long descent toward the sea.`,
    createdAt: now - 7200_000,
    updatedAt: now - 3600_000,
    lastSegmentIndex: 0,
    playbackSpeed: 1.0,
    engineMode: "online-gemini",
    geminiModel: "gemini-3.8-flash-lite-tts",
    geminiVoice: "Kore",
    personaStyle: DEFAULT_NARRATION_PERSONA,
    offlineVoiceUri: "",
  };

  return [hindiStory, englishStory];
}
