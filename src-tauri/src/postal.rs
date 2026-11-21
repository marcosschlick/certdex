use reqwest::{Client, StatusCode, Url};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::time::Duration;

const ZIPPOPOTAM_COUNTRIES: &str = "AD AR AS AT AU BD BE BG CA CH CZ DE DK DO ES FI FO FR GB GF GG GL GP GT GU GY HR HU IM IN IS IT JE JP LI LK LT LU MC MD MH MK MP MQ MX MY NL NO NZ PH PK PL PM PR PT RE RU SE SI SJ SK SM TH TR US VA VI YT ZA";

#[derive(Serialize)]
pub(crate) struct PostalPlace {
    city: String,
    state: String,
    state_code: String,
}

#[derive(Deserialize)]
struct BrazilPlace {
    localidade: Option<String>,
    uf: Option<String>,
}

#[derive(Deserialize)]
struct ZippopotamReply {
    #[serde(rename = "country abbreviation")]
    country_code: String,
    places: Vec<ZippopotamPlace>,
}

#[derive(Deserialize)]
struct ZippopotamPlace {
    #[serde(rename = "place name")]
    city: String,
    #[serde(default)]
    state: String,
    #[serde(rename = "state abbreviation", default)]
    state_code: String,
}

fn brazil_code(code: &str) -> Result<String, &'static str> {
    let digits = if code.len() == 9 && code.as_bytes().get(5) == Some(&b'-') {
        code.replace('-', "")
    } else {
        code.into()
    };
    if digits.len() == 8 && digits.bytes().all(|byte| byte.is_ascii_digit()) {
        Ok(digits)
    } else {
        Err("postal.invalid_code")
    }
}

fn international_code<'a>(country: &str, code: &'a str) -> Result<&'a str, &'static str> {
    if !(2..=12).contains(&code.len())
        || !code
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b' ' | b'-'))
        || !code.bytes().any(|byte| byte.is_ascii_alphanumeric())
    {
        return Err("postal.invalid_code");
    }
    match country {
        "US" => {
            let (zip, suffix) = code.split_once('-').unwrap_or((code, ""));
            if zip.len() != 5
                || !zip.bytes().all(|byte| byte.is_ascii_digit())
                || (zip != code
                    && (suffix.len() != 4 || !suffix.bytes().all(|byte| byte.is_ascii_digit())))
            {
                return Err("postal.invalid_code");
            }
            Ok(zip)
        }
        "CA" if code.len() >= 3 => Ok(&code[..3]),
        "NL" if code.len() >= 4 => Ok(&code[..4]),
        "GB" if code.contains(' ') => Ok(code.split(' ').next().unwrap_or(code)),
        "GB" if code.len() >= 5 => Ok(&code[..code.len() - 3]),
        _ => Ok(code),
    }
}

fn lookup_url(country: &str, code: &str) -> Result<Url, &'static str> {
    if country == "BR" {
        let digits = brazil_code(code)?;
        return Url::parse(&format!("https://viacep.com.br/ws/{digits}/json/"))
            .map_err(|_| "postal.lookup_failed");
    }
    if !ZIPPOPOTAM_COUNTRIES
        .split_ascii_whitespace()
        .any(|supported| supported == country)
    {
        return Err("postal.unsupported_country");
    }
    let code = international_code(country, code)?;
    let mut url = Url::parse("https://api.zippopotam.us").map_err(|_| "postal.lookup_failed")?;
    url.path_segments_mut()
        .map_err(|_| "postal.lookup_failed")?
        .extend([&country.to_ascii_lowercase(), code]);
    Ok(url)
}

async fn get_json<T: DeserializeOwned>(client: &Client, url: Url) -> Result<T, &'static str> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "postal.lookup_failed")?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err("postal.not_found");
    }
    if !response.status().is_success() {
        return Err("postal.lookup_failed");
    }
    response.json().await.map_err(|_| "postal.lookup_failed")
}

async fn lookup(country: &str, code: &str) -> Result<Vec<PostalPlace>, &'static str> {
    let url = lookup_url(country, code)?;
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "postal.lookup_failed")?;
    if country == "BR" {
        let reply: BrazilPlace = get_json(&client, url).await?;
        let (Some(city), Some(state_code)) = (reply.localidade, reply.uf) else {
            return Err("postal.not_found");
        };
        return Ok(vec![PostalPlace {
            city,
            state: String::new(),
            state_code,
        }]);
    }
    let reply: ZippopotamReply = get_json(&client, url).await?;
    if reply.country_code != country || reply.places.is_empty() {
        return Err("postal.not_found");
    }
    Ok(reply
        .places
        .into_iter()
        .map(|place| PostalPlace {
            city: place.city,
            state: place.state,
            state_code: place.state_code,
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn lookup_postal_code(
    country: String,
    postal_code: String,
) -> Result<Vec<PostalPlace>, String> {
    lookup(
        &country.trim().to_ascii_uppercase(),
        &postal_code.trim().to_ascii_uppercase(),
    )
    .await
    .map_err(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_supported_postal_codes_and_keeps_leading_zeroes() {
        assert_eq!(
            lookup_url("BR", "01001-000").unwrap().as_str(),
            "https://viacep.com.br/ws/01001000/json/"
        );
        assert_eq!(
            lookup_url("US", "00210-1234").unwrap().as_str(),
            "https://api.zippopotam.us/us/00210"
        );
        assert_eq!(
            lookup_url("CA", "M5V 3L9").unwrap().as_str(),
            "https://api.zippopotam.us/ca/M5V"
        );
        assert_eq!(
            lookup_url("GB", "SW1A1AA").unwrap().as_str(),
            "https://api.zippopotam.us/gb/SW1A"
        );
    }

    #[test]
    fn rejects_invalid_postal_codes_and_unsupported_countries() {
        assert_eq!(lookup_url("BR", "1234-567"), Err("postal.invalid_code"));
        assert_eq!(lookup_url("US", "12345-"), Err("postal.invalid_code"));
        assert_eq!(lookup_url("GB", "../1234"), Err("postal.invalid_code"));
        assert_eq!(lookup_url("BO", "1234"), Err("postal.unsupported_country"));
    }
}
