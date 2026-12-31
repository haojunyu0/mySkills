import sys
import runpy
import json
import os
import re
from urllib.parse import urlsplit
import httpx
import openai

# Provide the bundled single-image CLI with an explicit, single-attempt client.
def launch(argv, transport=None):
    cli, *args = argv
    if args[0] != 'generate':
        raise ValueError('single generation only')
    info = {'submitted': False}
    expected = os.environ['OPENAI_BASE_URL'].rstrip('/') + '/images/generations'
    if urlsplit(expected).scheme != 'https':
        raise ValueError('https required')

    def before(req):
        if info['submitted'] or str(req.url) != expected or req.method != 'POST':
            raise RuntimeError('request refused')
        info['submitted'] = True

    def after(res):
        info['http'] = res.status_code
        info['responseType'] = 'json' if 'json' in res.headers.get('content-type', '').lower() else 'other'
        rid = res.headers.get('x-request-id', '')
        if re.fullmatch(r'[a-zA-Z0-9_.:-]{5,96}', rid) and 'sk-' not in rid.lower() and os.environ['OPENAI_API_KEY'] not in rid:
            info['requestId'] = rid

    client = openai.OpenAI(max_retries=0, timeout=270, http_client=httpx.Client(
        transport=transport, follow_redirects=False, event_hooks={'request':[before], 'response':[after]}))
    original = openai.OpenAI
    old = sys.argv
    try:
        openai.OpenAI = lambda: client
        sys.argv = [cli] + args
        runpy.run_path(cli, run_name='__main__')
    finally:
        sys.argv = old
        openai.OpenAI = original
        client.close()
        print('HJY_META '+json.dumps(info), file=sys.stderr)


if __name__ == '__main__':
    launch(sys.argv[1:])
