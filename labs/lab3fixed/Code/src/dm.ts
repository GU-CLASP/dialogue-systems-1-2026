import { assign, createActor, setup } from "xstate";
import type { Settings } from "speechstate";
import { speechstate } from "speechstate";
import { createBrowserInspector } from "@statelyai/inspect";
import { KEY } from "./azure";
import type { DMContext, DMEvents } from "./types";

const inspector = createBrowserInspector();

const azureCredentials = {
  endpoint:
    "https://germanywestcentral.api.cognitive.microsoft.com/sts/v1.0/issuetoken",
  key: KEY,
};

const settings: Settings = {
  azureCredentials: azureCredentials,
  azureRegion: "germanywestcentral",
  asrDefaultCompleteTimeout: 0,
  asrDefaultNoInputTimeout: 5000,
  locale: "en-US",
  ttsDefaultVoice: "en-US-DavisNeural",
  bargeIn: false,
};

interface GrammarEntry {
  person?: string;
  day?: string;
  time?: string;
}

const grammar: { [index: string]: GrammarEntry } = {
  vlad: { person: "Vladislav Maraev" },
  bora: { person: "Bora Kara" },
  tal: { person: "Talha Bedir" },
  tom: { person: "Tom Södahl Bladsjö" },
  monday: { day: "Monday" },
  tuesday: { day: "Tuesday" },
  "10": { time: "10:00" },
  "11": { time: "11:00" },
  wednesday: { day: "Wednesday" },
  thursday: { day: "Thursday" },
  friday: { day: "Friday" },
  saturday: { day: "Saturday" },
  sunday: { day: "Sunday" },
  "9": { time: "09:00" },
  "12": { time: "12:00" },
  "13": { time: "13:00" },
  "14": { time: "14:00" },
  "15": { time: "15:00" },
  sean: { person: "Sean" },
};

function getPerson(utterance: string) {
  return (grammar[utterance.toLowerCase()] || {}).person;
}

function getDay(utterance: string) {
  return (grammar[utterance.toLowerCase()] || {}).day;
}

function getTime(utterance: string) {
  return (grammar[utterance.toLowerCase()] || {}).time;
}

const yesNoGrammar: { [index: string]: "yes" | "no" } = {
  yes: "yes",
  yeah: "yes",
  "of course": "yes",
  no: "no",
  nope: "no",
  "no way": "no",
};

function getYesNo(utterance: string) {
  return yesNoGrammar[utterance.toLowerCase()];
}


const dmMachine = setup({
  types: {
    context: {} as DMContext,
    events: {} as DMEvents,
  },
  actions: {
    "spst.speak": ({ context }, params: { utterance: string }) =>
      context.spstRef.send({
        type: "SPEAK",
        value: {
          utterance: params.utterance,
        },
      }),
    "spst.listen": ({ context }) =>
      context.spstRef.send({
        type: "LISTEN",
      }),
  },
}).createMachine({
  context: ({ spawn }) => ({
    spstRef: spawn(speechstate, { input: settings }),
    lastResult: null,
    person: null,
    day: null,
    time: null,
    wholeDay: null,
  }),
  id: "DM",
  initial: "Prepare",
  on: {
    ASR_NOINPUT: {
      actions: assign({ lastResult: null }),
    },
    CLICK: {
      target: ".Greeting",
      actions: assign( { 
        person: null,
        day: null,
        time: null,
        wholeDay: null,
        lastResult: null,
      }),
    },
  },
  states: {
    Prepare: {
      entry: ({ context }) => context.spstRef.send({ type: "PREPARE" }),
      on: { ASRTTS_READY: "WaitToStart" },
    },
    WaitToStart: {
      on: { CLICK: "Greeting" },
    },
    Greeting: {
      initial: "Prompt",
      on: {
        LISTEN_COMPLETE: [
          {
            target: "CheckGrammar",
            guard: ({ context }) => !!context.lastResult,
          },
          { target: ".NoInput" },
        ],
      },
      states: {
        Prompt: {
          entry: { type: "spst.speak", params: { utterance: `Let's create an appointment. Who are you meeting with?` } },
          on: { SPEAK_COMPLETE: "Ask" },
        },
        NoInput: {
          entry: {
            type: "spst.speak",
            params: { utterance: `I can't hear you!` },
          },
          on: { SPEAK_COMPLETE: "Prompt" },
        },
        Ask: {
          entry: { type: "spst.listen" },
          on: {
            RECOGNISED: {
              actions: assign(({ event }) => {
                return { 
                  lastResult: event.value,
                  person: getPerson(event.value[0].utterance) || null, 
                };
              }),
            },
          },
        },
      },
    },
    CheckGrammar: {
      entry: {
        type: "spst.speak",
        params: ({ context }) => ({
          utterance: context.person
          ? `OK, you are meeting ${context.person}.`
          : `Sorry, I don't know that person.`,
        }),
      },
      on: { 
        SPEAK_COMPLETE: [
          { target: "AskDay", guard: ({ context }) => !!context.person },
          { target: "Greeting"},
        ] 
      },
    },
    AskDay: {
      initial: "Prompt",
      on: {
        LISTEN_COMPLETE: [
          {target: "ConfirmDay", guard: ({ context }) => !!context.lastResult},
          {target: ".NoInput"},
        ],
      },
      states: {
        Prompt: {
          entry: { type: "spst.speak", params: { utterance: `On which day is your meeting?`} },
          on: { SPEAK_COMPLETE: "Ask" },
        },
        NoInput: {
          entry: { type: "spst.speak", params: { utterance: `I can't hear you!` } },
          on: { SPEAK_COMPLETE: "Prompt" },
        },
        Ask: {
          entry: { type: "spst.listen" },
          on: {
            RECOGNISED: {
              actions: assign(
                ({ event }) => {
                  return {
                    lastResult: event.value,
                    day: getDay(event.value[0].utterance) || null,
                  }
                }
              ),
            },
          },
        },
      }
    },
    ConfirmDay: {
      entry: {
        type: "spst.speak",
        params: ({ context }) => ({
          utterance: context.day
          ? `OK, ${context.day}.`
          : `Sorry, I don't know that day.`,
        }),
      },
      on: {
        SPEAK_COMPLETE: [
          { target: "AskWholeDay", guard: ({ context }) => !!context.day },
          { target: "AskDay" },
        ],
      },
    },
    AskWholeDay: {
      initial: "Prompt",
      on: {
        LISTEN_COMPLETE: [
          {target: "ConfirmWholeDay", guard: ({context}) => !!context.lastResult},
          {target: ".NoInput"},
        ],
      },
      states: {
        Prompt: {
          entry: { type: "spst.speak", params: { utterance: `Will it take the whole day?`} },
          on: { SPEAK_COMPLETE: "Ask"}
        },
        NoInput: {
          entry: {
            type: "spst.speak",
            params: { utterance: `I can't hear you!` },
          },
          on: { SPEAK_COMPLETE: "Prompt" },          
        },
        Ask: {
          entry: { type: "spst.listen" },
          on: {
            RECOGNISED: {
              actions: assign(({ event }) => {
                const answer = getYesNo(event.value[0].utterance);
                return {
                  lastResult: event.value,
                  wholeDay: answer === "yes" ? true : answer === "no" ? false : null,
                };
              }),
            },
          },
        },
      },
    },
    ConfirmWholeDay: {
      entry: {
        type: "spst.speak",
        params: ({ context }) => ({
          utterance:
            context.wholeDay === null
              ? `Sorry, please say yes or no.`
              : context.wholeDay
                ? `OK, the whole day.`
                : `OK, not the whole day.`,
        }),
      },
      on: {
        SPEAK_COMPLETE: [
          { target: "ConfirmAppointment", guard: ({ context }) => context.wholeDay === true },
          { target: "AskTime", guard: ({ context }) => context.wholeDay === false },
          { target: "AskWholeDay" },
        ],
      },
    },
    AskTime: {
      initial: "Prompt",
      on: {
        LISTEN_COMPLETE: [
          { target: "ConfirmTime", guard: ({ context }) => !!context.lastResult },
          { target: ".NoInput" },
        ],
      },
      states: {
        Prompt: {
          entry: { type: "spst.speak", params: { utterance: `What time is your meeting?` } },
          on: { SPEAK_COMPLETE: "Ask" },
        },
        NoInput: {
          entry: { type: "spst.speak", params: { utterance: `I can't hear you!` } },
          on: { SPEAK_COMPLETE: "Prompt" },
        },
        Ask: {
          entry: { type: "spst.listen" },
          on: {
            RECOGNISED: {
              actions: assign(({ event }) => {
                return {
                  lastResult: event.value,
                  time: getTime(event.value[0].utterance) || null,
                };
              }),
            },
          },
        },
      },
    },
    ConfirmTime: {
      entry: {
        type: "spst.speak",
        params: ({ context }) => ({
          utterance: context.time
            ? `OK, ${context.time}.`
            : `Sorry, I don't know that time.`,
        }),
      },
      on: {
        SPEAK_COMPLETE: [
          { target: "ConfirmAppointment", guard: ({ context }) => !!context.time },
          { target: "AskTime" },
        ],
      },
    },
    ConfirmAppointment: {
      entry: {
        type: "spst.speak",
        params: ({ context }) => ({
          utterance: context.wholeDay
            ? `Do you want me to create an appointment with ${context.person} on ${context.day} for the whole day?`
            : `Do you want me to create an appointment with ${context.person} on ${context.day} at ${context.time}?`,
        }),
      },
      on: { SPEAK_COMPLETE: "Created" },
    },
    Created: {
      entry: {
        type: "spst.speak",
        params: { utterance: `Your appointment has been created!` },
      },
      on: { SPEAK_COMPLETE: "Done" },
    },
    Done: {
      on: {
        CLICK: "Greeting",
      },
    },
  },
});

const dmActor = createActor(dmMachine, {
  inspect: inspector.inspect,
}).start();

dmActor.subscribe((state) => {
  console.group("State update");
  console.log("State value:", state.value);
  console.log("State context:", state.context);
  console.groupEnd();
});

export function setupButton(element: HTMLButtonElement) {
  element.addEventListener("click", () => {
    dmActor.send({ type: "CLICK" });
  });
  dmActor.subscribe((snapshot) => {
    const meta: { view?: string } = Object.values(
      snapshot.context.spstRef.getSnapshot().getMeta(),
    )[0] || {
      view: undefined,
    };
    element.innerHTML = `${meta.view}`;
  });
}
