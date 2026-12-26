"""Ordinary form submissions and navigation in the upstream browser builds."""
import json
import re

from lab import browser, require


def action(run, code, **data):
    return run("async page => {const input=" + json.dumps(data) + ";\n" + code + "\n}")


def post(rpc, address, community, title, body, link=None):
    with browser("seedit", rpc) as (origin, run):
        result = action(run, """
            await page.goto(input.url);
            await page.getByText(input.community, {exact:true}).first().waitFor({timeout:18000});
            await page.locator('#modern-submit-title').fill(input.title);
            await page.locator('#modern-submit-body').fill(input.body);
            if(input.link) await page.locator('#modern-submit-link').fill(input.link);
            await page.locator('form button[type=submit]').click({timeout:5000});
            await page.waitForURL('**/comments/**',{timeout:20000});
            await page.getByText(input.title,{exact:true}).first().waitFor({timeout:7000});
            return page.url().split('/comments/').pop();
        """, url=origin + "#/s/" + address + "/submit", community=community, title=title, body=body, link=link)
        require(re.fullmatch(r"Qm[1-9A-HJ-NP-Za-km-z]{44}", result), "no accepted post")
        print("Seedit accepted", community, result)
        return result


def forum(rpc, address):
    """Use only the first community's key. Discover the second by reading the first post."""
    with browser("bitsocial-forum", rpc) as (origin, run):
        result = []
        current = address
        for index in range(2):
            record = action(run, """
                await page.goto(input.url);
                const topic=page.locator('a[href*="/t/"]').filter({hasText:'Frankenstein'}).first();
                await topic.click({timeout:19000});
                const article=page.locator('article#post-1');
                await article.waitFor({timeout:13000});
                return {cid:page.url().split('/t/').pop(),title:await page.locator('h1').last().innerText(),
                  body:await article.innerText(), links:await article.locator('a').evaluateAll(as=>as.map(a=>a.href))};
            """, url=origin + "#/c/" + current)
            result.append(record)
            print("Forum opened", record["cid"], record["title"], record["links"])
            if index == 0:
                current = re.search(r"s/(12D3KooW[1-9A-HJ-NP-Za-km-z]{44})", record["body"])[1]
        return result
