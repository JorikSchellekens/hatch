#!/bin/sh
# Says something, and only then, when the mailbox needs a person: it restarted, is not healthy, or its
# disk is in trouble. For cron, which mails what a job prints:
#   * * * * * /path/to/packages/mailbox/watch.sh
# Or give it a command that takes the text: watch.sh curl -s -d @- https://ntfy.sh/<your topic>
name=${MAILBOX_NAME:-hatch-mailbox}
state=${MAILBOX_WATCH:-/var/tmp/$name.watch}
now=$(docker inspect -f 'started {{.State.StartedAt}}, restarts {{.RestartCount}}, {{.State.Status}}, {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$name" 2>/dev/null) || now='not there'
disk=$(docker exec "$name" node -e "fetch('http://127.0.0.1:' + (process.env.MAILBOX_HTTP_PORT || 8080) + '/metrics').then((r) => r.text()).then((t) => console.log(/disk_trouble (\d)/.exec(t)[1]))" 2>/dev/null) || disk='?'
case $now in *', starting') exit 0 ;; esac # the next time knows more
now="$now, disk trouble: $disk"
was=$(cat "$state" 2>/dev/null)
[ "$now" = "$was" ] && exit 0
printf '%s\n' "$now" > "$state"
[ -z "$was" ] && case $now in *'running, healthy, disk trouble: 0') exit 0 ;; esac # the first time, and all is well
if [ $# -gt 0 ]; then printf 'mailbox: %s\n' "$now" | "$@"; else printf 'mailbox: %s\n' "$now"; fi
