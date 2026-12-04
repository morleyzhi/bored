#!/bin/sh
# Fills an empty database with sample tasks for screenshots. Usage: BORED_DATABASE_URL=... BORED_PORT=... scripts/sample.sh
set -e
cd "$(dirname "$0")/.."
URL=http://127.0.0.1:${BORED_PORT:-4800}/api
add() { curl -s -X POST "$URL/items" -H 'content-type: application/json' -H "origin: http://127.0.0.1:${BORED_PORT:-4800}" -d "{\"ask\":\"$1\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).id'; }
comment() { curl -s -o /dev/null -X POST "$URL/items/$1/comments" -H 'content-type: application/json' -H "origin: http://127.0.0.1:${BORED_PORT:-4800}" -d "{\"body\":\"$2\"}"; }
set_task() { id=$1; shift; bin/board-set "$id" "$@" > /dev/null; }

ID=$(add 'Lisa needs braces and the union just traded away the dental plan')
set_task "$ID" --as union-agent --state done --area Plant --p critical --impact high --title 'Win the dental plan back' --outcome 'Mr. Burns gave in after the strike. Dental plan restored; Homer stays union president for one day.'
ID=$(add 'Beat Ned at softball for the plant team')
set_task "$ID" --as sports-agent --state done --area Plant --p medium --impact medium --title 'Win the softball pennant' --outcome 'Pennant won. Homer hit by the pitch with the bases loaded.'
ID=$(add 'Stay off Duff for one month like I promised Marge')
set_task "$ID" --as health-agent --state done --area Home --p high --impact high --title 'Go one month without beer' --outcome 'Made it 30 days. Celebrated with a bike ride with Marge instead.'
ID=$(add 'NASA picked me for the space shuttle. Do not break anything up there')
set_task "$ID" --as space-agent --state done --area Space --p critical --impact high --title 'Fly the shuttle without breaking it' --outcome 'Hatch fixed with the inanimate carbon rod. Crew home safe.'
ID=$(add 'Herb wants me to design a car for the average man')
set_task "$ID" --as car-agent --state backlog --area 'Powell Motors' --p low --impact high --title 'Design the Homer' --why 'Two bubble domes, three horns that all play La Cucaracha.'
ID=$(add 'Run for sanitation commissioner. Can someone else do it?')
set_task "$ID" --as civic-agent --state backlog --area Springfield --p low --impact medium --title 'Run for sanitation commissioner' --why 'Slogan drafted. Budget unknown.'
ID=$(add 'Take the Globex job and move the family to Cypress Creek')
set_task "$ID" --as hr-agent --state backlog --area Globex --p medium --impact medium --title 'Move to Cypress Creek for the Globex job' --why 'Hank Scorpio offers a hammock district and a team that loves me.'
ID=$(add 'Pass Nuclear Physics 101 or lose my job at the plant')
set_task "$ID" --as school-agent --state work --area 'Springfield U' --p critical --impact high --title 'Pass Nuclear Physics 101' --why 'The plant needs a college degree for the safety inspector job.' --waiting-on 'the nerds'
ID=$(add 'Gain 61 pounds so I can work from home')
set_task "$ID" --as health-agent --state work --area Home --p high --impact low --title 'Reach 300 lb to work from home' --why 'Disability rules let a 300 lb worker work at a home terminal.' --waiting-on 'Dr. Hibbert'
ID=$(add 'Frank Grimes hates me. Make him like me')
set_task "$ID" --as plant-agent --state work --area Plant --p medium --impact low --title 'Get Frank Grimes to like me' --why 'Dinner went badly. Lobster did not help.'
ID=$(add 'Find out who holds back the electric car')
set_task "$ID" --as lodge-agent --state work --area Stonecutters --p medium --impact medium --title 'Find out who holds back the electric car' --why 'Lodge member number 908 needs to know.'
ID=$(add 'Mr. Burns wants Bobo back. Maggie loves Bobo')
set_task "$ID" --as family-agent --state work --area Home --p high --impact high --title 'Decide what to do about Bobo' --why 'Burns offers a million dollars, three Hawaiian islands and a Ramones concert.'
ID=$(add 'Moe stole the Flaming Homer and renamed it')
set_task "$ID" --as bar-agent --state you --area "Moe's" --p high --impact medium --title 'Get credit for the Flaming Homer' --action 'Tell the reporter, or keep the secret ingredient?'

PLOW=$(add 'Start a snow plow business. Need a catchy ad for Channel 6')
set_task "$PLOW" --as plow-agent --state work --area 'Mr. Plow' --p critical --impact high --title 'Make the Mr. Plow late-night ad' --why 'Barney bought a bigger plow. Calls dropped by half this week.'
bin/board-reply "$PLOW" "Two jingles are recorded:

1. **A**: Call Mr. Plow, that's my name. That name again is Mr. Plow.
2. **B**: Call Mr. Plow, the man with the plow. KLondike 5-3226.

Both run 30 s at 3 AM, the cheapest slot." --as plow-agent > /dev/null
comment "$PLOW" 'A. And say the name twice.'
bin/board-reply --ask --action 'Book the 3 AM slot on Channel 6?' "$PLOW" "Done: A now says Mr. Plow twice. Channel 6 has the 3 AM slot open tonight for \$40.

Should I book it?" --as plow-agent > /dev/null
echo "$PLOW"
