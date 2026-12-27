#!/usr/bin/env bash
# 抓取商家公开页面，供编写库存解析规则
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
: > probe/index.txt
i=0
{ python3 -c "import json;print('\n'.join(sorted({d['buyUrl'] for d in json.load(open('data.json'))['deals'] if d['buyUrl']})))"
  cat <<U
https://dedione.com/store/special-vps-plans
https://dedione.com/store/los-angeles-kvm-vps-cn2gia
https://bandwagonhost.com/cart.php
https://greencloudvps.com/billing/store/budget-kvm-sale
https://www.dmit.io/cart.php
https://www.qqg.net/cart/template/pc/qqg_net_v13/api/product.js
https://www.qqg.net/cart/template/pc/qqg_net_v13/js/goods.js
https://www.qqg.net/clientarea/template/pc/qqg_net_v13/utils/request.js
https://www.qqg.net/clientarea/template/pc/qqg_net_v13/api/common.js
https://www.qqg.net/cart/goodsList.htm
https://www.qqg.net/console/v1/product/group/first
https://www.qqg.net/console/v1/product?page=1&limit=200
https://www.qqg.net/console/v1/product/19
https://www.qqg.net/console/v1/product/19/config_option
U
} | while read -r u; do
  i=$((i+1))
  code=$(curl -sL --max-time 20 -A "$UA" -o probe/$i.html -w '%{http_code}' "$u")
  echo "$i $u -> $code $(wc -c < probe/$i.html 2>/dev/null)" >> probe/index.txt
done
