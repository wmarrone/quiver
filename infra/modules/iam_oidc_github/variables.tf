variable "thumbprint_list" {
  description = "TLS thumbprints of the GitHub Actions OIDC root CA(s). AWS no longer strictly validates these (it uses its own trust store) but a non-empty list is still required by the API. Default covers GitHub Actions' current and prior intermediates."
  type        = list(string)
  default = [
    "6938fd4d98bab03faadb97b34396831e3780aea1",
    "1c58a3a8518e8759bf075b76b750d4f2df264fcd",
  ]
}
