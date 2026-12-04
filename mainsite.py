from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import math
import os
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from flask import Flask, jsonify, render_template

app = Flask(__name__)
PTAX_CURRENCIES = {
    "USD": "Dólar americano",
    "EUR": "Euro",
    "GBP": "Libra esterlina",
    "JPY": "Iene japonês",
    "CHF": "Franco suíço",
}
PTAX_ENDPOINT = (
    "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/"
    "CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,"
    "dataFinalCotacao=@dataFinalCotacao)"
)


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/comercio-exterior/")
def comercio_exterior():
    return render_template("comercio_exterior.html")


@app.get("/cotacoes/")
def cotacoes():
    return render_template("cotacoes.html")


def fetch_currency_quote(currency: str, start_date: str, end_date: str) -> dict:
    params = urlencode({
        "@moeda": f"'{currency}'",
        "@dataInicial": f"'{start_date}'",
        "@dataFinalCotacao": f"'{end_date}'",
        "$top": "100",
        "$format": "json",
    })
    request_url = f"{PTAX_ENDPOINT}?{params}"
    outbound_request = Request(request_url, headers={"User-Agent": "KanayamaCurrencyGuide/1.0"})
    with urlopen(outbound_request, timeout=12) as response:
        result = response.read().decode("utf-8")

    response_data = json.loads(result)
    quotes = response_data.get("value") if isinstance(response_data, dict) else None
    valid_quotes = [
        quote for quote in quotes or []
        if isinstance(quote, dict)
        and isinstance(quote.get("dataHoraCotacao"), str)
        and isinstance(quote.get("tipoBoletim"), str)
        and type(quote.get("cotacaoCompra")) in (int, float)
        and math.isfinite(quote["cotacaoCompra"])
        and type(quote.get("cotacaoVenda")) in (int, float)
        and math.isfinite(quote["cotacaoVenda"])
    ]
    if not valid_quotes:
        raise ValueError(f"O Banco Central não retornou cotação para {currency}.")

    latest = max(valid_quotes, key=lambda quote: quote["dataHoraCotacao"])
    return {
        "code": currency,
        "name": PTAX_CURRENCIES[currency],
        "buy": latest["cotacaoCompra"],
        "sell": latest["cotacaoVenda"],
        "timestamp": latest["dataHoraCotacao"],
        "bulletin": latest["tipoBoletim"],
    }


@app.get("/api/cambio")
def currency_quotes():
    today = datetime.now(timezone(timedelta(hours=-3))).date()
    start_date = (today - timedelta(days=14)).strftime("%m-%d-%Y")
    end_date = today.strftime("%m-%d-%Y")

    try:
        with ThreadPoolExecutor(max_workers=len(PTAX_CURRENCIES)) as executor:
            quotes = list(executor.map(
                lambda code: fetch_currency_quote(code, start_date, end_date),
                PTAX_CURRENCIES,
            ))
    except (OSError, URLError, ValueError, KeyError) as error:
        app.logger.error("Could not retrieve PTAX rates: %s", error)
        return jsonify(error="Não foi possível consultar as cotações do Banco Central agora."), 502

    response = jsonify(
        source="Banco Central do Brasil — PTAX",
        retrieved_at=datetime.now(timezone.utc).isoformat(),
        quotes=quotes,
    )
    response.headers["Cache-Control"] = "public, max-age=60"
    return response


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "5000")),
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )
