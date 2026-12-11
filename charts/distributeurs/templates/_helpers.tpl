{{- define "distributeurs.labels" -}}
app.kubernetes.io/part-of: distributeurs
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}
